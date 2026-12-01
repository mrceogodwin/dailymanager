import { NextResponse } from "next/server";
import { pool } from "../../../../../lib/db";
import { getSessionUser } from "../../../../../lib/session";
import { getWorkspaceForUser } from "../../../../../lib/workspace-context";
import { isSameOriginMutation } from "../../../../../lib/request-security";
import { createRestorePreviewToken, inspectWorkspaceBackup, MAX_RESTORE_BYTES } from "../../../../../lib/workspace-restore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request) {
  if (!isSameOriginMutation(request)) {
    return NextResponse.json({ error: "This request could not be verified. Refresh and try again." }, { status: 403 });
  }
  let rawBody = "";
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "Please log in to continue." }, { status: 401 });
    const workspace = await getWorkspaceForUser(user.id);
    if (!workspace) return NextResponse.json({ error: "Workspace not found." }, { status: 404 });
    if (String(workspace.owner_user_id) !== String(user.id)) {
      return NextResponse.json({ error: "Only the workspace owner can run a recovery check." }, { status: 403 });
    }

    const declaredLength = Number(request.headers.get("content-length") || 0);
    if (declaredLength > MAX_RESTORE_BYTES) {
      return NextResponse.json({ error: "Backup file exceeds the 15 MB limit." }, { status: 413 });
    }
    rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_RESTORE_BYTES) {
      return NextResponse.json({ error: "Backup file exceeds the 15 MB limit." }, { status: 413 });
    }
    let backup;
    try { backup = JSON.parse(rawBody); }
    catch { return NextResponse.json({ error: "Backup file is not valid JSON." }, { status: 400 }); }

    const client = await pool.connect();
    try {
      const checked = await inspectWorkspaceBackup(backup, workspace, client);
      const previewToken = checked.referenceProblems.length === 0 && checked.pendingOfflineChanges === 0
        ? createRestorePreviewToken({
            workspaceId: workspace.id,
            userId: user.id,
            backupSha256: checked.backupSha256,
            preflightFingerprint: checked.preflightFingerprint,
          })
        : null;

      return NextResponse.json({
        ok: true,
        preview_only: true,
        writes_performed: false,
        workspace: { id: String(workspace.id), name: workspace.name },
        source_format: checked.sourceFormat,
        backup_sha256: checked.backupSha256,
        source_exported_at: backup.exported_at || null,
        total_records: checked.totalRecords,
        record_counts: checked.recordCounts,
        existing_id_conflicts: checked.existingIdConflicts,
        duplicate_source_ids: checked.duplicateSourceIds,
        member_mapping: checked.memberMapping,
        tasks_with_unmapped_assignees: checked.tasksWithUnmappedAssignees,
        reference_problem_count: checked.referenceProblems.length,
        reference_problems: checked.referenceProblems,
        pending_offline_changes: checked.pendingOfflineChanges,
        preview_token: previewToken,
        confirmation_expires_in_seconds: previewToken ? 900 : 0,
        recovery_scope: {
          append_only: true,
          maps_members_by_email: true,
          unmatched_assignees_become_unassigned: true,
          billing_history: false,
          subscriptions: false,
          historical_activity: false,
          invitations_and_user_accounts: false,
        },
        recommendation: "No data was changed. A restore will create new copies with new record IDs, match members by normalized email, and leave unmatched assignees unassigned. Current records will not be replaced. Billing history, subscriptions, historical activity, invitations, accounts and pending offline changes are not imported.",
      }, { headers: { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" } });
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("DailyManager recovery preview failed:", error);
    const status = Number.isInteger(error?.status) && error.status >= 400 && error.status < 500 ? error.status : 500;
    return NextResponse.json({ error: error.message || "Could not inspect this backup against the workspace." }, { status });
  }
}
