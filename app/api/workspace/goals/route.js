import { NextResponse } from "next/server";
import { getSessionUser } from "../../../../lib/session";
import { getWorkspaceForUser } from "../../../../lib/workspace-context";
import { query } from "../../../../lib/db";
import { isSameOriginMutation } from "../../../../lib/request-security";
import {
  calculateGoalProgress,
  calculateKeyResultProgress,
  GOAL_STATUSES,
  KEY_RESULT_METRICS,
  parseGoalDate,
} from "../../../../lib/goals";

export const runtime = "nodejs";

function isUuid(value) {
  return /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(String(value ?? ""));
}

function readText(value, maxLength) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text.length <= maxLength ? text : null;
}

function readNumber(value) {
  if (value == null || (typeof value === "string" && !value.trim())) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || Math.abs(number) > 999999999999.99) return null;
  return number;
}

async function validateWorkspaceOwner(ownerId, workspaceId) {
  if (!ownerId) return null;
  if (!isUuid(ownerId)) throw Object.assign(new Error("Choose a valid owner."), { status: 400 });
  const member = await query(
    "SELECT user_id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2",
    [workspaceId, ownerId]
  );
  if (!member.rowCount) throw Object.assign(new Error("The selected owner must be a member of this workspace."), { status: 400 });
  return String(ownerId);
}

function canEditGoal(goal, userId, canManageWorkspace) {
  return canManageWorkspace ||
    String(goal.created_by) === String(userId) ||
    (goal.owner_user_id && String(goal.owner_user_id) === String(userId));
}

function dateRangeIsValid(startDate, dueDate) {
  return !startDate || !dueDate || startDate <= dueDate;
}

function responseError(message, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) return responseError("Please log in to continue.", 401);
    const workspace = await getWorkspaceForUser(user.id);
    if (!workspace?.id) return responseError("Workspace not found.", 404);

    const membership = await query(
      "SELECT 1 FROM workspace_members WHERE workspace_id = $1 AND user_id = $2",
      [workspace.id, user.id]
    );
    if (!membership.rowCount) return responseError("You are not a member of this workspace.", 403);

    const [goalResult, keyResult] = await Promise.all([
      query(
        "SELECT g.id, g.title, g.description, g.status, g.owner_user_id, owner.name AS owner_name, owner.email AS owner_email, g.start_date, g.due_date, g.created_by, g.created_at, g.updated_at " +
        "FROM workspace_goals g LEFT JOIN app_users owner ON owner.id = g.owner_user_id " +
        "WHERE g.workspace_id = $1 " +
        "ORDER BY CASE g.status WHEN 'active' THEN 0 WHEN 'at_risk' THEN 1 WHEN 'draft' THEN 2 WHEN 'completed' THEN 3 ELSE 4 END, g.due_date ASC NULLS LAST, g.updated_at DESC",
        [workspace.id]
      ),
      query(
        "SELECT kr.id, kr.goal_id, kr.title, kr.description, kr.metric_type, kr.unit, kr.start_value, kr.current_value, kr.target_value, kr.owner_user_id, owner.name AS owner_name, owner.email AS owner_email, kr.created_by, kr.position, kr.created_at, kr.updated_at " +
        "FROM workspace_key_results kr LEFT JOIN app_users owner ON owner.id = kr.owner_user_id " +
        "WHERE kr.workspace_id = $1 ORDER BY kr.goal_id, kr.position ASC, kr.created_at ASC",
        [workspace.id]
      ),
    ]);

    const resultsByGoal = new Map();
    for (const item of keyResult.rows) {
      const bucket = resultsByGoal.get(String(item.goal_id)) || [];
      bucket.push({ ...item, progress: calculateKeyResultProgress(item) });
      resultsByGoal.set(String(item.goal_id), bucket);
    }

    const goals = goalResult.rows.map((goal) => {
      const key_results = resultsByGoal.get(String(goal.id)) || [];
      return {
        ...goal,
        key_results,
        progress: calculateGoalProgress(key_results),
        key_result_count: key_results.length,
      };
    });
    return NextResponse.json({ goals });
  } catch (error) {
    console.error("DailyManager goals GET error:", error);
    return responseError(error.message || "Could not load goals.", error.status || 500);
  }
}

export async function POST(request) {
  if (!isSameOriginMutation(request)) {
    return responseError("This request could not be verified. Refresh the page and try again.", 403);
  }

  try {
    const user = await getSessionUser();
    if (!user) return responseError("Please log in to continue.", 401);
    const workspace = await getWorkspaceForUser(user.id);
    if (!workspace?.id) return responseError("Workspace not found.", 404);

    let body;
    try {
      body = await request.json();
    } catch {
      return responseError("Please submit valid JSON.");
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return responseError("Request body must be a JSON object.");
    }

    const membership = await query(
      "SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2",
      [workspace.id, user.id]
    );
    if (!membership.rowCount) return responseError("You are not a member of this workspace.", 403);
    const role = membership.rows[0].role || "member";
    const canManageWorkspace =
      String(workspace.owner_user_id) === String(user.id) || role === "admin";
    if (role === "viewer" && !canManageWorkspace) {
      return responseError("Your workspace role is view-only. Ask the workspace owner for edit access.", 403);
    }

    if (body.kind === "goal_create") {
      const title = readText(body.title, 140);
      const description = typeof body.description === "string" ? body.description.trim() : "";
      const status = body.status === undefined ? "active" : body.status;
      const startDate = parseGoalDate(body.start_date);
      const dueDate = parseGoalDate(body.due_date);
      if (!title) return responseError("Goal title is required and must be 140 characters or fewer.");
      if (description.length > 2000) return responseError("Goal description must be 2,000 characters or fewer.");
      if (!GOAL_STATUSES.includes(status)) return responseError("Choose a valid goal status.");
      if (startDate === undefined || dueDate === undefined) return responseError("Choose valid goal dates.");
      if (!dateRangeIsValid(startDate, dueDate)) return responseError("The due date cannot be before the start date.");
      const ownerId = await validateWorkspaceOwner(body.owner_user_id, workspace.id);
      const result = await query(
        "INSERT INTO workspace_goals (workspace_id, title, description, status, owner_user_id, start_date, due_date, created_by) " +
        "VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
        [workspace.id, title, description, status, ownerId, startDate, dueDate, user.id]
      );
      return NextResponse.json({ ok: true, id: result.rows[0].id }, { status: 201 });
    }

    if (body.kind === "goal_update") {
      if (!isUuid(body.id)) return responseError("A valid goal ID is required.");
      const found = await query(
        "SELECT id, title, description, status, owner_user_id, start_date, due_date, created_by " +
        "FROM workspace_goals WHERE id = $1 AND workspace_id = $2",
        [body.id, workspace.id]
      );
      if (!found.rowCount) return responseError("Goal not found in the active workspace.", 404);
      const goal = found.rows[0];
      if (!canEditGoal(goal, user.id, canManageWorkspace)) {
        return responseError("Only the goal owner, creator, or a workspace admin can edit this goal.", 403);
      }

      const title = body.title === undefined ? goal.title : readText(body.title, 140);
      const description = body.description === undefined ? goal.description : String(body.description).trim();
      const status = body.status === undefined ? goal.status : body.status;
      const oldStart = goal.start_date ? String(goal.start_date).slice(0, 10) : null;
      const oldDue = goal.due_date ? String(goal.due_date).slice(0, 10) : null;
      const startDate = body.start_date === undefined ? parseGoalDate(oldStart) : parseGoalDate(body.start_date);
      const dueDate = body.due_date === undefined ? parseGoalDate(oldDue) : parseGoalDate(body.due_date);
      if (!title) return responseError("Goal title is required and must be 140 characters or fewer.");
      if (description.length > 2000) return responseError("Goal description must be 2,000 characters or fewer.");
      if (!GOAL_STATUSES.includes(status)) return responseError("Choose a valid goal status.");
      if (startDate === undefined || dueDate === undefined) return responseError("Choose valid goal dates.");
      if (!dateRangeIsValid(startDate, dueDate)) return responseError("The due date cannot be before the start date.");
      const ownerId = body.owner_user_id === undefined
        ? goal.owner_user_id
        : await validateWorkspaceOwner(body.owner_user_id, workspace.id);

      await query(
        "UPDATE workspace_goals SET title = $1, description = $2, status = $3, owner_user_id = $4, start_date = $5, due_date = $6, updated_at = NOW() " +
        "WHERE id = $7 AND workspace_id = $8",
        [title, description, status, ownerId, startDate, dueDate, body.id, workspace.id]
      );
      return NextResponse.json({ ok: true });
    }

    if (body.kind === "goal_delete") {
      if (!isUuid(body.id)) return responseError("A valid goal ID is required.");
      const found = await query(
        "SELECT id, title, created_by FROM workspace_goals WHERE id = $1 AND workspace_id = $2",
        [body.id, workspace.id]
      );
      if (!found.rowCount) return responseError("Goal not found in the active workspace.", 404);
      if (!canManageWorkspace && String(found.rows[0].created_by) !== String(user.id)) {
        return responseError("Only the goal creator or a workspace admin can delete this goal.", 403);
      }
      await query("DELETE FROM workspace_goals WHERE id = $1 AND workspace_id = $2", [body.id, workspace.id]);
      return NextResponse.json({ ok: true });
    }

    if (body.kind === "key_result_create") {
      if (!isUuid(body.goal_id)) return responseError("A valid goal ID is required.");
      const goalResult = await query(
        "SELECT id, created_by, owner_user_id FROM workspace_goals WHERE id = $1 AND workspace_id = $2",
        [body.goal_id, workspace.id]
      );
      if (!goalResult.rowCount) return responseError("Goal not found in the active workspace.", 404);
      const goal = goalResult.rows[0];
      if (!canEditGoal(goal, user.id, canManageWorkspace)) {
        return responseError("Only the goal owner, creator, or a workspace admin can add key results.", 403);
      }

      const title = readText(body.title, 140);
      const description = typeof body.description === "string" ? body.description.trim() : "";
      const metricType = body.metric_type === undefined ? "number" : body.metric_type;
      const startValue = body.start_value === undefined ? 0 : readNumber(body.start_value);
      const currentValue = body.current_value === undefined ? startValue : readNumber(body.current_value);
      const targetValue = readNumber(body.target_value);
      if (!title) return responseError("Key result title is required and must be 140 characters or fewer.");
      if (description.length > 1000) return responseError("Key result description must be 1,000 characters or fewer.");
      if (!KEY_RESULT_METRICS.includes(metricType)) return responseError("Choose a valid key result metric.");
      if (startValue === null || currentValue === null || targetValue === null) return responseError("Enter valid start, current, and target values.");
      if (targetValue === startValue) return responseError("The target value must be different from the starting value.");
      const unit = typeof body.unit === "string" ? body.unit.trim().slice(0, 16) : "";
      const ownerId = await validateWorkspaceOwner(body.owner_user_id, workspace.id);
      const result = await query(
        "INSERT INTO workspace_key_results (workspace_id, goal_id, title, description, metric_type, unit, start_value, current_value, target_value, owner_user_id, created_by) " +
        "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id",
        [workspace.id, body.goal_id, title, description, metricType, unit, startValue, currentValue, targetValue, ownerId, user.id]
      );
      return NextResponse.json({ ok: true, id: result.rows[0].id }, { status: 201 });
    }

    if (body.kind === "key_result_update" || body.kind === "key_result_delete") {
      if (!isUuid(body.id)) return responseError("A valid key result ID is required.");
      const found = await query(
        "SELECT kr.id, kr.goal_id, kr.title, kr.description, kr.metric_type, kr.unit, kr.start_value, kr.current_value, kr.target_value, kr.owner_user_id, kr.created_by, " +
        "g.created_by AS goal_created_by, g.owner_user_id AS goal_owner_user_id " +
        "FROM workspace_key_results kr JOIN workspace_goals g ON g.id = kr.goal_id AND g.workspace_id = kr.workspace_id " +
        "WHERE kr.id = $1 AND kr.workspace_id = $2",
        [body.id, workspace.id]
      );
      if (!found.rowCount) return responseError("Key result not found in the active workspace.", 404);
      const item = found.rows[0];
      const canEdit =
        canManageWorkspace ||
        String(item.goal_created_by) === String(user.id) ||
        (item.goal_owner_user_id && String(item.goal_owner_user_id) === String(user.id)) ||
        String(item.created_by) === String(user.id) ||
        (item.owner_user_id && String(item.owner_user_id) === String(user.id));
      if (!canEdit) return responseError("Only the goal owner, creator, key result owner, or a workspace admin can change this key result.", 403);

      if (body.kind === "key_result_delete") {
        await query("DELETE FROM workspace_key_results WHERE id = $1 AND workspace_id = $2", [body.id, workspace.id]);
        return NextResponse.json({ ok: true });
      }

      const title = body.title === undefined ? item.title : readText(body.title, 140);
      const description = body.description === undefined ? item.description : String(body.description).trim();
      const metricType = body.metric_type === undefined ? item.metric_type : body.metric_type;
      const startValue = body.start_value === undefined ? Number(item.start_value) : readNumber(body.start_value);
      const currentValue = body.current_value === undefined ? Number(item.current_value) : readNumber(body.current_value);
      const targetValue = body.target_value === undefined ? Number(item.target_value) : readNumber(body.target_value);
      const unit = body.unit === undefined ? item.unit : (typeof body.unit === "string" ? body.unit.trim().slice(0, 16) : null);
      const ownerId = body.owner_user_id === undefined
        ? item.owner_user_id
        : await validateWorkspaceOwner(body.owner_user_id, workspace.id);
      if (!title) return responseError("Key result title is required and must be 140 characters or fewer.");
      if (description.length > 1000) return responseError("Key result description must be 1,000 characters or fewer.");
      if (!KEY_RESULT_METRICS.includes(metricType)) return responseError("Choose a valid key result metric.");
      if (startValue === null || currentValue === null || targetValue === null) return responseError("Enter valid start, current, and target values.");
      if (targetValue === startValue) return responseError("The target value must be different from the starting value.");

      await query(
        "UPDATE workspace_key_results SET title = $1, description = $2, metric_type = $3, unit = $4, start_value = $5, current_value = $6, target_value = $7, owner_user_id = $8, updated_at = NOW() " +
        "WHERE id = $9 AND workspace_id = $10",
        [title, description, metricType, unit || "", startValue, currentValue, targetValue, ownerId, body.id, workspace.id]
      );
      return NextResponse.json({ ok: true });
    }

    return responseError("Unknown Goals & OKRs action.");
  } catch (error) {
    console.error("DailyManager goals POST error:", error);
    return responseError(error.message || "Could not save this goal or key result.", error.status || 500);
  }
}
