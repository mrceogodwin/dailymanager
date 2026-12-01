import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const MAX_RESTORE_RECORDS = 10000;
export const MAX_RESTORE_BYTES = 15 * 1024 * 1024;
export const RESTORE_COLLECTIONS = ["projects", "tasks", "notes", "task_comments", "activity", "billing_payments"];

function httpError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function validId(value) {
  return (typeof value === "string" && value.length > 0 && value.length <= 128) ||
    (typeof value === "number" && Number.isSafeInteger(value));
}

function checkList(value, key) {
  if (value !== undefined && (!Array.isArray(value) || value.length > MAX_RESTORE_RECORDS)) {
    throw httpError("The " + key.replaceAll("_", " ") + " section is invalid or too large.");
  }
  return Array.isArray(value) ? value : [];
}

function dateValue(value, field) {
  if (value === undefined || value === null || value === "") return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw httpError("A " + field + " value in this backup is invalid.");
  return date;
}

function safeText(value, field, maxLength, required = false) {
  if (typeof value !== "string" || value.length > maxLength || (required && !value.trim())) {
    throw httpError("A " + field + " value in this backup is invalid.");
  }
  return value;
}

function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function backupDigest(backup) {
  return digest(JSON.stringify(backup));
}

export async function inspectWorkspaceBackup(backup, workspace, client) {
  if (!backup || typeof backup !== "object" || Array.isArray(backup)) throw httpError("Submit a valid backup object.");
  if (backup.version !== 1 || !["DailyManager workspace export", "DailyManager on-device backup"].includes(backup.format)) {
    throw httpError("This backup format or version is not supported.");
  }

  const sourceWorkspace = backup.format === "DailyManager workspace export" ? backup.workspace : backup.snapshot?.workspace;
  const sourceWorkspaceId = backup.format === "DailyManager workspace export"
    ? sourceWorkspace?.id
    : (backup.workspace_id || sourceWorkspace?.id);
  if (!sourceWorkspace || !validId(sourceWorkspaceId)) throw httpError("The backup has no valid workspace identity.");
  if (String(sourceWorkspaceId) !== String(workspace.id)) {
    throw httpError("This backup belongs to a different workspace. Switch to its original workspace before recovery.", 409);
  }

  const source = backup.format === "DailyManager workspace export" ? backup : backup.snapshot;
  const collections = {};
  let totalRecords = 0;
  for (const key of RESTORE_COLLECTIONS) {
    collections[key] = checkList(source[key], key);
    totalRecords += collections[key].length;
  }
  const sourceMembers = checkList(backup.format === "DailyManager workspace export" ? backup.members : source.members, "members");
  totalRecords += sourceMembers.length;
  if (totalRecords > MAX_RESTORE_RECORDS) throw httpError("This backup contains too many records for one recovery review.", 413);

  const referenceProblems = [];
  const duplicateSourceIds = {};
  for (const key of RESTORE_COLLECTIONS) {
    if (collections[key].some(item => !item || typeof item !== "object" || Array.isArray(item))) {
      referenceProblems.push("The " + key.replaceAll("_", " ") + " section contains an invalid record.");
    }
  }
  for (const key of ["projects", "tasks", "notes", "task_comments"]) {
    const ids = collections[key].map(item => item?.id).filter(validId).map(String);
    duplicateSourceIds[key] = ids.length - new Set(ids).size;
    if (duplicateSourceIds[key] > 0) referenceProblems.push("The backup contains duplicate " + key.replaceAll("_", " ") + " IDs.");
  }

  const projectIds = new Set(collections.projects.map(item => String(item?.id)));
  const taskIds = new Set(collections.tasks.map(item => String(item?.id)));
  for (const project of collections.projects) {
    if (!validId(project?.id)) referenceProblems.push("A project is missing its record ID.");
  }
  for (const task of collections.tasks) {
    if (!validId(task?.id)) referenceProblems.push("A task is missing its record ID.");
    if (task?.project_id && !projectIds.has(String(task.project_id))) {
      referenceProblems.push("A task refers to a project that is not included in the backup.");
    }
  }
  for (const comment of collections.task_comments) {
    if (!validId(comment?.id)) referenceProblems.push("A task comment is missing its record ID.");
    if (!taskIds.has(String(comment?.task_id))) {
      referenceProblems.push("A task comment refers to a task that is not included in the backup.");
    }
  }
  for (const note of collections.notes) {
    if (!validId(note?.id)) referenceProblems.push("A note is missing its record ID.");
  }

  // Validate fields before recovery so malformed exports cannot inject invalid
  // states, oversized text, or invalid timestamp values into the workspace.
  const projectStatuses = new Set(["active", "on_hold", "completed", "archived"]);
  const taskStatuses = new Set(["todo", "in_progress", "done", "cancelled"]);
  const priorities = new Set(["low", "medium", "high", "urgent"]);
  try {
    for (const project of collections.projects) {
      safeText(project.name, "project name", 160, true);
      safeText(project.description ?? "", "project description", 2000);
      if (project.status && !projectStatuses.has(project.status)) throw httpError("A project status in this backup is not supported.");
      if (project.color && !/^#[0-9a-fA-F]{6}$/.test(project.color)) throw httpError("A project color in this backup is invalid.");
    }
    for (const task of collections.tasks) {
      safeText(task.title, "task title", 500, true);
      safeText(task.description ?? "", "task description", 4000);
      if (task.status && !taskStatuses.has(task.status)) throw httpError("A task status in this backup is not supported.");
      if (task.priority && !priorities.has(task.priority)) throw httpError("A task priority in this backup is not supported.");
      dateValue(task.due_at, "task due date");
      dateValue(task.completed_at, "task completion date");
    }
    for (const note of collections.notes) {
      safeText(note.title, "note title", 200, true);
      safeText(note.body ?? "", "note body", 20000);
    }
    for (const comment of collections.task_comments) {
      safeText(comment.body, "task comment", 5000, true);
    }
  } catch (error) {
    referenceProblems.push(error.message);
  }
  if (referenceProblems.length > 30) referenceProblems.length = 30;

  const [projects, tasks, notes, comments, currentMembers] = await Promise.all([
    client.query("SELECT id FROM projects WHERE workspace_id = $1", [workspace.id]),
    client.query("SELECT id FROM tasks WHERE workspace_id = $1", [workspace.id]),
    client.query("SELECT id FROM workspace_notes WHERE workspace_id = $1", [workspace.id]),
    client.query("SELECT id FROM task_comments WHERE workspace_id = $1", [String(workspace.id)]),
    client.query("SELECT wm.user_id, LOWER(u.email) AS email FROM workspace_members wm JOIN app_users u ON u.id = wm.user_id WHERE wm.workspace_id = $1", [workspace.id]),
  ]);
  const existing = {
    projects: new Set(projects.rows.map(row => String(row.id))),
    tasks: new Set(tasks.rows.map(row => String(row.id))),
    notes: new Set(notes.rows.map(row => String(row.id))),
    task_comments: new Set(comments.rows.map(row => String(row.id))),
  };
  const existingIdConflicts = {};
  for (const key of Object.keys(existing)) {
    existingIdConflicts[key] = collections[key].filter(item => validId(item?.id) && existing[key].has(String(item.id))).length;
  }

  const currentByEmail = new Map(currentMembers.rows.map(row => [String(row.email).trim().toLowerCase(), String(row.user_id)]));
  const sourceById = new Map();
  for (const member of sourceMembers) {
    const id = member?.user_id ?? member?.id;
    if (validId(id)) sourceById.set(String(id), String(member?.email || "").trim().toLowerCase());
  }
  const sourceUserToCurrentUser = new Map();
  const unmatchedMembers = [];
  for (const [sourceUserId, email] of sourceById.entries()) {
    const targetUserId = email ? currentByEmail.get(email) : null;
    if (targetUserId) sourceUserToCurrentUser.set(sourceUserId, targetUserId);
    else unmatchedMembers.push(email || "Unknown email");
  }
  const referencedAssignees = new Set(
    collections.tasks
      .flatMap(task => [task?.assigned_to, task?.assignee_user_id])
      .filter(value => value !== undefined && value !== null && String(value).trim() !== "")
      .map(String)
  );
  const unmappedAssigneeIds = [...referencedAssignees].filter(id => !sourceUserToCurrentUser.has(id));
  const tasksWithUnmappedAssignees = collections.tasks.filter(task => {
    const candidates = [task?.assignee_user_id, task?.assigned_to]
      .filter(value => value !== undefined && value !== null && String(value).trim() !== "")
      .map(String);
    return candidates.length > 0 && !candidates.some(id => sourceUserToCurrentUser.has(id));
  }).length;
  if (backup.format === "DailyManager on-device backup" &&
      (backup.snapshot_completeness?.complete === false || source.snapshot_meta?.complete === false)) {
    referenceProblems.push("This on-device snapshot is incomplete and cannot be restored safely.");
  }
  const memberMapping = {
    source_members: sourceMembers.length,
    matched_by_email: sourceUserToCurrentUser.size,
    unmatched_members: unmatchedMembers.slice(0, 30),
  };

  const recordCounts = Object.fromEntries(RESTORE_COLLECTIONS.map(key => [key, collections[key].length]));
  const pendingOfflineChanges = Array.isArray(backup.pending_offline_changes) ? backup.pending_offline_changes.length : 0;
  const backupSha256 = backupDigest(backup);
  const fingerprintData = {
    workspace_id: String(workspace.id),
    backup_sha256: backupSha256,
    total_records: totalRecords,
    record_counts: recordCounts,
    existing_id_conflicts: existingIdConflicts,
    duplicate_source_ids: duplicateSourceIds,
    member_mapping: memberMapping,
    source_user_map: [...sourceUserToCurrentUser.entries()].sort((a, b) => a[0].localeCompare(b[0])),
    tasks_with_unmapped_assignees: tasksWithUnmappedAssignees,
    reference_problems: referenceProblems,
    pending_offline_changes: pendingOfflineChanges,
  };
  const preflightFingerprint = digest(JSON.stringify(fingerprintData));

  return {
    backup,
    source,
    sourceWorkspace,
    sourceWorkspaceId,
    collections,
    sourceMembers,
    sourceUserToCurrentUser,
    totalRecords,
    recordCounts,
    existingIdConflicts,
    duplicateSourceIds,
    memberMapping,
    unmappedAssigneeIds,
    tasksWithUnmappedAssignees,
    referenceProblems,
    pendingOfflineChanges,
    backupSha256,
    preflightFingerprint,
    sourceFormat: backup.format,
  };
}

function confirmationSecret() {
  const value = process.env.DAILYMANAGER_RESTORE_CONFIRMATION_SECRET;
  if (!value || value.length < 64) {
    throw Object.assign(new Error("Backup recovery confirmation is not configured for this environment."), { status: 503 });
  }
  return value;
}

export function createRestorePreviewToken({ workspaceId, userId, backupSha256, preflightFingerprint }) {
  const payload = {
    v: 1,
    workspace_id: String(workspaceId),
    user_id: String(userId),
    backup_sha256: backupSha256,
    preflight_fingerprint: preflightFingerprint,
    expires_at: Date.now() + 15 * 60 * 1000,
    nonce: randomBytes(16).toString("hex"),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", confirmationSecret()).update(encoded).digest("base64url");
  return encoded + "." + signature;
}

export function verifyRestorePreviewToken(token) {
  if (typeof token !== "string" || token.length > 4096) throw httpError("Run a fresh backup check before restoring.", 400);
  const parts = token.split(".");
  if (parts.length !== 2) throw httpError("The backup confirmation is invalid. Run the check again.", 400);
  const expected = createHmac("sha256", confirmationSecret()).update(parts[0]).digest();
  let supplied;
  try { supplied = Buffer.from(parts[1], "base64url"); } catch { throw httpError("The backup confirmation is invalid.", 400); }
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    throw httpError("The backup confirmation is invalid. Run the check again.", 400);
  }
  let payload;
  try { payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")); }
  catch { throw httpError("The backup confirmation is invalid.", 400); }
  if (!payload || payload.v !== 1 || !Number.isFinite(payload.expires_at) || payload.expires_at <= Date.now()) {
    throw httpError("This backup confirmation has expired. Run the check again.", 410);
  }
  return payload;
}
