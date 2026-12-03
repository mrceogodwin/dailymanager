import test from "node:test";
import assert from "node:assert/strict";
import { buildWorkspaceReport, createWorkspaceReportCsv } from "../lib/workspace-report.mjs";

const projects = [{ id: "p1", name: "Website" }];
const tasks = [
  { id: "1", title: "Plan", status: "todo", priority: "high", project_id: "p1", due_at: "2026-12-01T10:00:00Z", assigned_to: "A" },
  { id: "2", title: "Build", status: "in_progress", priority: "high", project_id: "p1", due_at: "2026-12-10T10:00:00Z", assigned_to: "A" },
  { id: "3", title: "Ship", status: "done", priority: "medium", project_id: null, due_at: "2026-11-20T10:00:00Z" },
  { id: "4", title: "Cancelled", status: "cancelled", priority: "low", project_id: "p1", due_at: "2026-11-01T10:00:00Z" },
];

test("workspace report filters by status, priority and project", () => {
  const report = buildWorkspaceReport({ tasks, projects, status: "todo", priority: "high", projectId: "p1" });
  assert.deepEqual(report.filtered.map((task) => task.id), ["1"]);
  assert.equal(report.completedCount, 0);
});

test("workspace report groups tasks and excludes completed/cancelled from overdue", () => {
  const report = buildWorkspaceReport({
    tasks,
    projects,
    groupBy: "project",
    now: new Date("2026-12-03T00:00:00Z"),
  });
  assert.equal(report.groups.find((group) => group.label === "Website").total, 3);
  assert.equal(report.groups.find((group) => group.label === "Website").overdue, 1);
  assert.equal(report.overdueCount, 1);
  assert.equal(report.completedCount, 1);
});

test("workspace report groups by assignee and uses an unassigned bucket", () => {
  const report = buildWorkspaceReport({ tasks, projects, groupBy: "assignee" });
  assert.equal(report.groups.find((group) => group.label === "A").total, 2);
  assert.equal(report.groups.find((group) => group.label === "Unassigned").total, 2);
});

test("CSV export quotes values, escapes quotes, and includes UTF-8 BOM", () => {
  const csv = createWorkspaceReportCsv([{ title: 'Say "hello"', status: "todo", priority: "low", project_id: null }]);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes('"Say ""hello"""'));
  assert.ok(csv.includes('"No project"'));
});
