const ACTIVE_SUBSCRIPTION_STATES = new Set(["active", "trialing", "past_due"]);

/**
 * Decide whether a workspace should retain paid access for a provider event.
 * A cancellation scheduled at period end does not revoke access already paid for.
 */
export function shouldRetainWorkspaceAccess(status, currentPeriodEnd, now = Date.now()) {
  const normalizedStatus = String(status || "").trim().toLowerCase();
  if (ACTIVE_SUBSCRIPTION_STATES.has(normalizedStatus)) return true;
  if (normalizedStatus !== "cancelled") return false;

  const periodEnd = currentPeriodEnd ? new Date(currentPeriodEnd).getTime() : Number.NaN;
  const nowTime = now instanceof Date ? now.getTime() : Number(now);
  return Number.isFinite(periodEnd) && Number.isFinite(nowTime) && periodEnd > nowTime;
}
