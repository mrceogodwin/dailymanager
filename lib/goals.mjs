export function calculateKeyResultProgress({ start_value = 0, current_value = 0, target_value = 0 } = {}) {
  const start = Number(start_value);
  const current = Number(current_value);
  const target = Number(target_value);
  if (![start, current, target].every(Number.isFinite)) return 0;
  if (target === start) return current === target ? 100 : 0;
  const ratio = target > start
    ? (current - start) / (target - start)
    : (start - current) / (start - target);
  return Math.round(Math.max(0, Math.min(1, ratio)) * 100);
}

export function calculateGoalProgress(keyResults = []) {
  if (!Array.isArray(keyResults) || keyResults.length === 0) return 0;
  const progress = keyResults.map((item) => (
    Number.isFinite(Number(item?.progress))
      ? Number(item.progress)
      : calculateKeyResultProgress(item)
  ));
  return Math.round(progress.reduce((total, value) => total + value, 0) / progress.length);
}

export function parseGoalDate(value) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
  return value;
}

export const GOAL_STATUSES = ["draft", "active", "at_risk", "completed", "archived"];
export const KEY_RESULT_METRICS = ["number", "percentage", "currency", "boolean"];
