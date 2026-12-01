import { NextResponse } from "next/server";
import { pool } from "../../../../lib/db";
import { getSessionUser } from "../../../../lib/session";
import { getWorkspaceForUser } from "../../../../lib/workspace-context";
import { isSameOriginMutation } from "../../../../lib/request-security";
import {
  backupDigest,
  inspectWorkspaceBackup,
  MAX_RESTORE_BYTES,
  verifyRestorePreviewToken,
} from "../../../../lib/workspace-restore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function validDate(value) {
  return value ? new Date(value) : null;
}

export async function POST(request) {
  if (!isSameOriginMutation(request)) {
    return NextResponse.json({ error: "This request could not be verified. Refresh and try again." }, { status: 403 });
  }

  let requestBody;
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "Please log in to continue." }, { status: 401 });
    const workspace = await getWorkspaceForUser(user.id);
    if (!workspace) return NextResponse.json({ error: "Workspace not found." }, { status: 404 });
    if (String(workspace.owner_user_id) !== String(user.id)) {
      return NextResponse.json({ error: "Only the workspace owner can restore workspace data." }, { status: 403 });
    }

    const declaredLength = Number(request.headers.get("content-length") || 0);
    if (declaredLength > MAX_RESTORE_BYTES + 16 * 1024) {
      return NextResponse.json({ error: "Backup file exceeds the 15 MB limit." }, { status: 413 });
    }
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_RESTORE_BYTES + 16 * 1024) {
      return NextResponse.json({ error: "Backup file exceeds the 15 MB limit." }, { status: 413 });
    }
    try { requestBody = JSON.parse(rawBody); }
    catch { return NextResponse.json({ error: "Submit a valid restore confirmation." }, { status: 400 }); }

    if (!requestBody || typeof requestBody !== "object" || Array.isArray(requestBody) ||
        !requestBody.backup || requestBody.confirmation !== "RESTORE") {
      return NextResponse.json({ error: "Select a backup, complete the confirmation, and type RESTORE to continue." }, { status: 400 });
    }
    const backupBytes = Buffer.byteLength(JSON.stringify(requestBody.backup), "utf8");
    if (backupBytes > MAX_RESTORE_BYTES) {
      return NextResponse.json({ error: "Backup file exceeds the 15 MB limit." }, { status: 413 });
    }

    const confirmation = verifyRestorePreviewToken(requestBody.preview_token);
    if (confirmation.user_id !== String(user.id) || confirmation.workspace_id !== String(workspace.id)) {
      return NextResponse.json({ error: "This confirmation belongs to another user or workspace. Run the check again." }, { status: 403 });
    }
    if (confirmation.backup_sha256 !== backupDigest(requestBody.backup)) {
      return NextResponse.json({ error: "The selected backup changed after the check. Run the check again." }, { status: 409 });
    }

    const client = await pool.connect();
    let transactionOpen = false;
    try {
      await client.query("BEGIN");
      transactionOpen = true;

      // Serialize recovery writes for this workspace and re-check ownership in
      // the transaction so two restores cannot race or target a stale workspace.
      const lockedWorkspace = await client.query(
        "SELECT id, name, owner_user_id FROM workspaces WHERE id = $1 FOR UPDATE",
        [workspace.id]
      );
      if (!lockedWorkspace.rowCount || String(lockedWorkspace.rows[0].owner_user_id) !== String(user.id)) {
        throw Object.assign(new Error("The workspace could not be locked for recovery."), { status: 409 });
      }

      const checked = await inspectWorkspaceBackup(requestBody.backup, lockedWorkspace.rows[0], client);
      if (checked.backupSha256 !== confirmation.backup_sha256 ||
          checked.preflightFingerprint !== confirmation.preflight_fingerprint) {
        throw Object.assign(new Error("The backup or workspace changed after the check. Run the conflict check again."), { status: 409 });
      }
      if (checked.referenceProblems.length > 0) {
        throw Object.assign(new Error("This backup has validation issues and cannot be restored. Review the conflict check."), { status: 422 });
      }
      if (checked.pendingOfflineChanges > 0) {
        throw Object.assign(new Error("This backup contains pending offline changes. Sync them before creating a restore copy."), { status: 422 });
      }

      // The workspace row lock serializes this digest check and the following
      // inserts. An identical completed backup cannot be imported twice.
      const previousRestore = await client.query(
        "SELECT id FROM workspace_activity WHERE workspace_id = $1 AND action = 'restored' AND entity_type = 'workspace_restore' AND entity_id = $2 LIMIT 1",
        [String(workspace.id), checked.backupSha256]
      );
      if (previousRestore.rowCount) {
        throw Object.assign(new Error("This exact backup has already been restored to this workspace. Choose a different backup or contact support if you need help."), { status: 409 });
      }

      const projectIdMap = new Map();
      const taskIdMap = new Map();
      const counts = { projects: 0, tasks: 0, notes: 0, task_comments: 0 };

      // Always generate new database IDs. Existing records are never updated,
      // deleted, truncated, or assigned their source backup IDs.
      for (const project of checked.collections.projects) {
        const inserted = await client.query(
          "INSERT INTO projects (workspace_id, name, description, status, color, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
          [
            workspace.id,
            project.name.trim(),
            project.description || "",
            project.status || "active",
            project.color || "#ff8759",
            user.id,
          ]
        );
        projectIdMap.set(String(project.id), inserted.rows[0].id);
        counts.projects += 1;
      }

      for (const task of checked.collections.tasks) {
        const sourceAssignees = [task.assignee_user_id, task.assigned_to].filter(value => value !== undefined && value !== null && String(value).trim() !== "");
        const mappedAssignee = sourceAssignees.map(value => checked.sourceUserToCurrentUser.get(String(value))).find(Boolean) || null;
        const projectId = task.project_id ? projectIdMap.get(String(task.project_id)) : null;
        const inserted = await client.query(
          "INSERT INTO tasks (workspace_id, project_id, title, description, status, priority, due_at, assignee_user_id, assigned_to, created_by, completed_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id",
          [
            workspace.id,
            projectId || null,
            task.title.trim(),
            task.description || "",
            task.status || "todo",
            task.priority || "medium",
            validDate(task.due_at),
            mappedAssignee,
            mappedAssignee ? String(mappedAssignee) : null,
            user.id,
            task.status === "done" ? validDate(task.completed_at) : null,
          ]
        );
        taskIdMap.set(String(task.id), inserted.rows[0].id);
        counts.tasks += 1;
      }

      for (const note of checked.collections.notes) {
        await client.query(
          "INSERT INTO workspace_notes (workspace_id, title, body, created_by) VALUES ($1, $2, $3, $4)",
          [workspace.id, note.title.trim(), note.body || "", user.id]
        );
        counts.notes += 1;
      }

      for (const comment of checked.collections.task_comments) {
        const newTaskId = taskIdMap.get(String(comment.task_id));
        if (!newTaskId) {
          throw Object.assign(new Error("A task comment could not be linked to its restored task. Nothing was imported."), { status: 422 });
        }
        // Historical comment authors are not trusted or recreated. Restored
        // comments are attributed to the owner performing this recovery.
        await client.query(
          "INSERT INTO task_comments (workspace_id, task_id, user_id, body) VALUES ($1, $2, $3, $4)",
          [String(workspace.id), String(newTaskId), String(user.id), comment.body]
        );
        counts.task_comments += 1;
      }

      const summary = "Restored " + counts.projects + " projects, " + counts.tasks + " tasks, " +
        counts.notes + " notes and " + counts.task_comments + " task comments from a DailyManager backup.";
      const audit = await client.query(
        "INSERT INTO workspace_activity (workspace_id, actor_id, actor_name, action, entity_type, entity_id, summary) VALUES ($1, $2, $3, 'restored', 'workspace_restore', $4, $5) RETURNING id, created_at",
        [String(workspace.id), String(user.id), user.name || "Workspace owner", checked.backupSha256, summary]
      );

      await client.query("COMMIT");
      transactionOpen = false;
      return NextResponse.json({
        ok: true,
        append_only: true,
        workspace: { id: String(workspace.id), name: workspace.name },
        restore_id: String(audit.rows[0].id),
        restored_at: audit.rows[0].created_at,
        backup_sha256: checked.backupSha256,
        inserted: counts,
        total_inserted: Object.values(counts).reduce((sum, count) => sum + count, 0),
        excluded: ["billing_payments", "subscriptions", "historical_activity", "workspace_invitations", "user_accounts", "sessions", "pending_offline_changes"],
        identity_policy: "Members were matched by normalized email. Unmatched assignees remain unassigned. Restored comments are attributed to the workspace owner who performed the recovery.",
        message: "Backup records were added as new copies. Existing workspace records were not replaced or deleted.",
      }, { headers: { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" } });
    } catch (error) {
      if (transactionOpen) await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("DailyManager workspace restore failed:", error);
    const status = Number.isInteger(error?.status) && error.status >= 400 && error.status < 500 ? error.status : 500;
    return NextResponse.json({ error: error.message || "Workspace recovery is temporarily unavailable." }, { status });
  }
}
