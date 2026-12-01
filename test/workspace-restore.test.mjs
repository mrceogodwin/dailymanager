import test, { before } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  backupDigest,
  createRestorePreviewToken,
  inspectWorkspaceBackup,
  verifyRestorePreviewToken,
} from "../lib/workspace-restore.js";

const secret = "a".repeat(64);
const workspaceId = "11111111-1111-4111-8111-111111111111";
const sourceUserId = "source-user-001";
const targetUserId = "22222222-2222-4222-8222-222222222222";

before(() => {
  process.env.DAILYMANAGER_RESTORE_CONFIRMATION_SECRET = secret;
});

function sampleBackup() {
  return {
    format: "DailyManager workspace export",
    version: 1,
    exported_at: "2026-12-01T10:00:00.000Z",
    workspace: { id: workspaceId, name: "QA workspace" },
    members: [{ user_id: sourceUserId, name: "QA Member", email: "member@example.test", role: "member" }],
    projects: [{
      id: "source-project-1",
      name: "QA project",
      description: "Project description",
      status: "active",
      color: "#112233",
    }],
    tasks: [{
      id: "source-task-1",
      project_id: "source-project-1",
      title: "QA task",
      description: "Task description",
      status: "todo",
      priority: "medium",
      due_at: "2026-12-05T00:00:00.000Z",
      completed_at: null,
      assignee_user_id: sourceUserId,
      assigned_to: sourceUserId,
    }],
    notes: [{ id: "source-note-1", title: "QA note", body: "Note body" }],
    task_comments: [{ id: "source-comment-1", task_id: "source-task-1", body: "QA comment" }],
    activity: [],
    billing_payments: [],
    subscription: null,
  };
}

function fakeClient({ existing = {}, members = [{ user_id: targetUserId, email: "member@example.test" }] } = {}) {
  return {
    async query(sql) {
      if (sql.includes("FROM projects WHERE workspace_id")) return { rows: (existing.projects || []).map(id => ({ id })) };
      if (sql.includes("FROM tasks WHERE workspace_id")) return { rows: (existing.tasks || []).map(id => ({ id })) };
      if (sql.includes("FROM workspace_notes WHERE workspace_id")) return { rows: (existing.notes || []).map(id => ({ id })) };
      if (sql.includes("FROM task_comments WHERE workspace_id")) return { rows: (existing.task_comments || []).map(id => ({ id })) };
      if (sql.includes("FROM workspace_members wm")) return { rows: members };
      throw new Error("Unexpected test query: " + sql);
    },
  };
}

test("valid export passes preflight and maps members by normalized email", async () => {
  const backup = sampleBackup();
  const result = await inspectWorkspaceBackup(backup, { id: workspaceId, name: "QA workspace" }, fakeClient({
    members: [{ user_id: targetUserId, email: " MEMBER@example.test " }],
  }));

  assert.equal(result.referenceProblems.length, 0);
  assert.equal(result.totalRecords, 5);
  assert.equal(result.recordCounts.projects, 1);
  assert.equal(result.recordCounts.tasks, 1);
  assert.equal(result.recordCounts.notes, 1);
  assert.equal(result.recordCounts.task_comments, 1);
  assert.equal(result.memberMapping.matched_by_email, 1);
  assert.equal(result.sourceUserToCurrentUser.get(sourceUserId), targetUserId);
  assert.equal(result.tasksWithUnmappedAssignees, 0);
  assert.equal(result.preflightFingerprint.length, 64);
  assert.equal(result.backupSha256, backupDigest(backup));
});

test("existing record IDs are reported as conflicts but remain eligible for append-only copies", async () => {
  const result = await inspectWorkspaceBackup(sampleBackup(), { id: workspaceId }, fakeClient({
    existing: {
      projects: ["source-project-1"],
      tasks: ["source-task-1"],
      notes: ["source-note-1"],
      task_comments: ["source-comment-1"],
    },
  }));

  assert.deepEqual(result.existingIdConflicts, {
    projects: 1,
    tasks: 1,
    notes: 1,
    task_comments: 1,
  });
  assert.equal(result.referenceProblems.length, 0);
});

test("backup from a different workspace is rejected before database comparison", async () => {
  const backup = sampleBackup();
  backup.workspace.id = "33333333-3333-4333-8333-333333333333";

  await assert.rejects(
    inspectWorkspaceBackup(backup, { id: workspaceId }, fakeClient()),
    error => error.status === 409 && /different workspace/i.test(error.message),
  );
});

test("missing task-to-project and comment-to-task references are reported", async () => {
  const backup = sampleBackup();
  backup.tasks[0].project_id = "missing-project";
  backup.task_comments[0].task_id = "missing-task";
  const result = await inspectWorkspaceBackup(backup, { id: workspaceId }, fakeClient());

  assert.ok(result.referenceProblems.some(problem => /project that is not included/i.test(problem)));
  assert.ok(result.referenceProblems.some(problem => /task that is not included/i.test(problem)));
});

test("duplicate source IDs and unsupported task states block a safe preview", async () => {
  const backup = sampleBackup();
  backup.projects.push({ ...backup.projects[0] });
  backup.tasks[0].status = "executing";
  const result = await inspectWorkspaceBackup(backup, { id: workspaceId }, fakeClient());

  assert.ok(result.referenceProblems.some(problem => /duplicate projects IDs/i.test(problem)));
  assert.ok(result.referenceProblems.some(problem => /task status.*not supported/i.test(problem)));
  assert.equal(result.duplicateSourceIds.projects, 1);
});

test("unmatched assignees are counted and do not become arbitrary workspace members", async () => {
  const backup = sampleBackup();
  backup.members[0].email = "missing@example.test";
  const result = await inspectWorkspaceBackup(backup, { id: workspaceId }, fakeClient());

  assert.equal(result.memberMapping.matched_by_email, 0);
  assert.equal(result.tasksWithUnmappedAssignees, 1);
  assert.deepEqual(result.memberMapping.unmatched_members, ["missing@example.test"]);
});

test("incomplete on-device snapshots and pending offline changes are identified", async () => {
  const backup = {
    format: "DailyManager on-device backup",
    version: 1,
    workspace_id: workspaceId,
    snapshot_completeness: { complete: false },
    pending_offline_changes: [{ kind: "task" }],
    snapshot: {
      workspace: { id: workspaceId, name: "QA workspace" },
      snapshot_meta: { complete: false },
      members: [],
      projects: [],
      tasks: [],
      notes: [],
      task_comments: [],
      activity: [],
      billing_payments: [],
    },
  };
  const result = await inspectWorkspaceBackup(backup, { id: workspaceId }, fakeClient());

  assert.equal(result.pendingOfflineChanges, 1);
  assert.ok(result.referenceProblems.some(problem => /snapshot is incomplete/i.test(problem)));
});

test("confirmation token binds the preview to its user, workspace and backup fingerprint", () => {
  const token = createRestorePreviewToken({
    workspaceId,
    userId: targetUserId,
    backupSha256: "b".repeat(64),
    preflightFingerprint: "c".repeat(64),
  });
  const payload = verifyRestorePreviewToken(token);

  assert.equal(payload.workspace_id, workspaceId);
  assert.equal(payload.user_id, targetUserId);
  assert.equal(payload.backup_sha256, "b".repeat(64));
  assert.equal(payload.preflight_fingerprint, "c".repeat(64));
});

test("tampered confirmation token is rejected", () => {
  const token = createRestorePreviewToken({
    workspaceId,
    userId: targetUserId,
    backupSha256: "b".repeat(64),
    preflightFingerprint: "c".repeat(64),
  });
  const [encoded, signature] = token.split(".");
  const tampered = encoded + "." + (signature[0] === "A" ? "B" : "A") + signature.slice(1);

  assert.throws(() => verifyRestorePreviewToken(tampered), /confirmation is invalid/i);
});

test("expired but correctly signed confirmation token is rejected", () => {
  const token = createRestorePreviewToken({
    workspaceId,
    userId: targetUserId,
    backupSha256: "b".repeat(64),
    preflightFingerprint: "c".repeat(64),
  });
  const [encoded] = token.split(".");
  const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  payload.expires_at = Date.now() - 1000;
  const expiredEncoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", secret).update(expiredEncoded).digest("base64url");

  assert.throws(() => verifyRestorePreviewToken(expiredEncoded + "." + signature), error => error.status === 410);
});
