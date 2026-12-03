export function buildWorkspaceReport({
  tasks = [],
  projects = [],
  groupBy = "project",
  status = "all",
  priority = "all",
  projectId = "all",
  now = new Date(),
} = {}) {
  const projectNames = new Map(projects.map((project) => [String(project.id), project.name]));
  const filtered = tasks.filter((task) =>
    (status === "all" || task.status === status) &&
    (priority === "all" || task.priority === priority) &&
    (projectId === "all" || String(task.project_id || "") === projectId)
  );

  const labelFor = (task) => {
    if (groupBy === "project") return projectNames.get(String(task.project_id)) || "No project";
    if (groupBy === "assignee") return task.assigned_to_name || task.assignee_name || task.assigned_to || "Unassigned";
    if (groupBy === "priority") return (task.priority || "medium").replace(/^./, (letter) => letter.toUpperCase());
    if (task.status === "todo") return "Open";
    return (task.status || "todo").replace(/_/g, " ").replace(/^./, (letter) => letter.toUpperCase());
  };

  const isOverdue = (task) => {
    if (task.status === "done" || task.status === "cancelled" || !task.due_at) return false;
    const due = new Date(task.due_at);
    return !Number.isNaN(due.getTime()) && due < now;
  };

  const grouped = new Map();
  for (const task of filtered) {
    const label = labelFor(task);
    const summary = grouped.get(label) || { label, total: 0, completed: 0, open: 0, overdue: 0 };
    summary.total += 1;
    if (task.status === "done") summary.completed += 1;
    else if (task.status !== "cancelled") summary.open += 1;
    if (isOverdue(task)) summary.overdue += 1;
    grouped.set(label, summary);
  }

  const groups = [...grouped.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
  const completedCount = filtered.filter((task) => task.status === "done").length;
  const overdueCount = filtered.filter(isOverdue).length;

  return { filtered, groups, completedCount, overdueCount };
}

export function createWorkspaceReportCsv(tasks, projects = []) {
  const projectNames = new Map(projects.map((project) => [String(project.id), project.name]));
  const rows = [
    ["Task", "Status", "Priority", "Project", "Assignee", "Due date"],
    ...tasks.map((task) => [
      task.title,
      task.status,
      task.priority,
      projectNames.get(String(task.project_id)) || "No project",
      task.assigned_to_name || task.assignee_name || task.assigned_to || "Unassigned",
      task.due_at || "",
    ]),
  ];
  return "\uFEFF" + rows.map((row) =>
    row.map((value) => '"' + String(value ?? "").replace(/"/g, '""') + '"').join(",")
  ).join("\n");
}
