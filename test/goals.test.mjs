import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateGoalProgress,
  calculateKeyResultProgress,
  parseGoalDate,
} from "../lib/goals.mjs";

test("key result progress handles upward targets and clamps to 0–100", () => {
  assert.equal(calculateKeyResultProgress({ start_value: 0, current_value: 5, target_value: 10 }), 50);
  assert.equal(calculateKeyResultProgress({ start_value: 0, current_value: -1, target_value: 10 }), 0);
  assert.equal(calculateKeyResultProgress({ start_value: 0, current_value: 15, target_value: 10 }), 100);
});

test("key result progress handles reduction targets", () => {
  assert.equal(calculateKeyResultProgress({ start_value: 100, current_value: 60, target_value: 20 }), 50);
  assert.equal(calculateKeyResultProgress({ start_value: 100, current_value: 10, target_value: 20 }), 100);
});

test("goal progress is the rounded average of its key results", () => {
  assert.equal(calculateGoalProgress([{ progress: 50 }, { progress: 80 }, { progress: 100 }]), 77);
  assert.equal(calculateGoalProgress([]), 0);
});

test("invalid numeric values do not produce a NaN progress result", () => {
  assert.equal(calculateKeyResultProgress({ start_value: "bad", current_value: 5, target_value: 10 }), 0);
});

test("goal dates must be real ISO calendar dates", () => {
  assert.equal(parseGoalDate("2026-12-03"), "2026-12-03");
  assert.equal(parseGoalDate("2026-02-29"), undefined);
  assert.equal(parseGoalDate("2026-2-03"), undefined);
  assert.equal(parseGoalDate(""), null);
});
