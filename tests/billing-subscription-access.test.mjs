import test from "node:test";
import assert from "node:assert/strict";
import { shouldRetainWorkspaceAccess } from "../lib/billing-subscription-access.mjs";

const NOW = Date.parse("2026-11-30T12:00:00.000Z");

test("active subscriptions retain workspace access", () => {
  assert.equal(shouldRetainWorkspaceAccess("active", null, NOW), true);
});

test("trialing subscriptions retain workspace access", () => {
  assert.equal(shouldRetainWorkspaceAccess("trialing", null, NOW), true);
});

test("past-due subscriptions retain access during provider retries", () => {
  assert.equal(shouldRetainWorkspaceAccess("past_due", null, NOW), true);
});

test("end-of-period cancellation retains access while paid time remains", () => {
  assert.equal(shouldRetainWorkspaceAccess("cancelled", "2026-12-01T00:00:00.000Z", NOW), true);
});

test("cancellation at the exact period end does not retain access", () => {
  assert.equal(shouldRetainWorkspaceAccess("cancelled", "2026-11-30T12:00:00.000Z", NOW), false);
});

test("an elapsed paid period does not retain access", () => {
  assert.equal(shouldRetainWorkspaceAccess("cancelled", "2026-11-29T23:59:59.000Z", NOW), false);
});

test("missing or invalid cancellation period end does not retain access", () => {
  assert.equal(shouldRetainWorkspaceAccess("cancelled", null, NOW), false);
  assert.equal(shouldRetainWorkspaceAccess("cancelled", "not-a-date", NOW), false);
});

test("expired and unknown subscription states do not retain access", () => {
  assert.equal(shouldRetainWorkspaceAccess("expired", "2026-12-01T00:00:00.000Z", NOW), false);
  assert.equal(shouldRetainWorkspaceAccess("unknown", "2026-12-01T00:00:00.000Z", NOW), false);
});
