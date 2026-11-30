import { NextResponse } from "next/server";
import { query } from "../../../../lib/db";
import { getSessionUser } from "../../../../lib/session";
import { getWorkspaceForUser } from "../../../../lib/workspace-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    const [workspace, workspacesResult, verificationResult] = await Promise.all([
      getWorkspaceForUser(user.id),
      query(
        `SELECT w.id, w.name, w.plan, w.trial_ends_at, w.owner_user_id, m.role
           FROM workspaces w
           JOIN workspace_members m ON m.workspace_id = w.id
          WHERE m.user_id = $1
          ORDER BY w.created_at ASC, w.id ASC`,
        [user.id]
      ),
      query("SELECT email_verified_at FROM app_users WHERE id=$1 LIMIT 1", [user.id]),
    ]);
    const workspaces = workspacesResult.rows;
    if (!workspace) return NextResponse.json({ error: "No workspace is linked to this account." }, { status: 409 });

    const [projectsResult, tasksResult, notesResult, membersResult, countsResult] = await Promise.all([
      query("SELECT id, name, description, status, color FROM projects WHERE workspace_id = $1 ORDER BY updated_at DESC", [workspace.id]),
      query(
        `SELECT t.id, t.title, t.description, t.status, t.priority, t.project_id, t.due_at,
                t.created_at, t.updated_at, t.assigned_to, p.name AS project_name,
                assigned_user.name AS assignee_name, assigned_user.email AS assignee_email
           FROM tasks t LEFT JOIN projects p ON p.id = t.project_id
           LEFT JOIN app_users assigned_user ON assigned_user.id::text = t.assigned_to
          WHERE t.workspace_id = $1 ORDER BY t.created_at DESC LIMIT 500`,
        [workspace.id]
      ),
      query("SELECT id, title, body, created_at, updated_at FROM workspace_notes WHERE workspace_id = $1 ORDER BY updated_at DESC LIMIT 200", [workspace.id]),
      query("SELECT m.user_id AS id, u.name, u.email, m.role, m.created_at FROM workspace_members m JOIN app_users u ON u.id = m.user_id WHERE m.workspace_id = $1 ORDER BY CASE WHEN m.user_id = $2 THEN 0 ELSE 1 END, m.created_at ASC", [workspace.id, user.id]),
      query(`SELECT (SELECT COUNT(*)::int FROM tasks WHERE workspace_id = $1) AS tasks_total,
                    (SELECT COUNT(*)::int FROM workspace_notes WHERE workspace_id = $1) AS notes_total,
                    (SELECT COUNT(*)::int FROM projects WHERE workspace_id = $1) AS projects_total,
                    (SELECT COUNT(*)::int FROM workspace_members WHERE workspace_id = $1) AS members_total`, [workspace.id]),
    ]);
    return NextResponse.json({
      user: { id: user.id, name: user.name, email: user.email, email_verified_at: verificationResult.rows[0]?.email_verified_at || null },
      workspace,
      workspaces,
      projects: projectsResult.rows,
      tasks: tasksResult.rows,
      notes: notesResult.rows,
      members: membersResult.rows,
      snapshot_meta: {
        generated_at: new Date().toISOString(),
        counts: countsResult.rows[0],
        loaded: { tasks: tasksResult.rows.length, notes: notesResult.rows.length, projects: projectsResult.rows.length, members: membersResult.rows.length },
        complete: Number(countsResult.rows[0]?.tasks_total || 0) === tasksResult.rows.length && Number(countsResult.rows[0]?.notes_total || 0) === notesResult.rows.length && Number(countsResult.rows[0]?.projects_total || 0) === projectsResult.rows.length && Number(countsResult.rows[0]?.members_total || 0) === membersResult.rows.length,
      },
    }, { headers: { "Cache-Control": "private, no-store, max-age=0", "Pragma": "no-cache" } });
  } catch (error) {
    console.error("DailyManager workspace load failed", error);
    return NextResponse.json({ error: error.status === 503 ? error.message : "Workspace is temporarily unavailable." }, { status: error.status || 500 });
  }
}
