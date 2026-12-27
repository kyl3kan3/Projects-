import { test } from "node:test";
import assert from "node:assert/strict";
import { computeOvertimeSplit, projectWeekHours } from "../src/lib/overtime.ts";

const start = new Date("2026-06-01T05:00:00Z");
const sample = {
  hoursToDate: 31.5, thresholdHours: 40,
  remainingWeekdays: [
    { weekday: 4, trailingHours: [6, 8, 4, 6] },
    { weekday: 5, trailingHours: [6, 7, 6, 7] },
  ],
};

test("remaining weekday averages reproduce the 31.5 to 44 hour projection", async () => {
  const result = await projectWeekHours("worker", start, sample);
  assert.deepEqual(result, { userId: "worker", weekStart: start,
    hoursToDate: 31.5, thresholdHours: 40, projectedHours: 44 });
  assert.notEqual(result.weekStart, start);
  const done = await projectWeekHours("worker", start, { ...sample, remainingWeekdays: [] });
  assert.equal(done.projectedHours, 31.5);
});

test("incomplete histories, duplicate days and non-finite inputs never generate a projection", async () => {
  await assert.rejects(projectWeekHours("worker", start), /history/);
  for (const change of [
    { hoursToDate: NaN }, { thresholdHours: -5 },
    { remainingWeekdays: [sample.remainingWeekdays[0], sample.remainingWeekdays[0]] },
    { remainingWeekdays: [{ weekday: 5, trailingHours: [5, 6, 7] }] },
    { remainingWeekdays: [{ weekday: 5, trailingHours: [5, 6, 7, -1] }] },
  ]) await assert.rejects(projectWeekHours("worker", start, { ...sample, ...change }), RangeError);
});

const record = { userId: "worker", rule: "weekly_40", regularHours: 2.5, overtimeHours: 1 };
test("empty selection is zero, otherwise only previously classified hours are added", async () => {
  assert.deepEqual(await computeOvertimeSplit([], "weekly_40"), { regularHours: 0, overtimeHours: 0 });
  const rows = new Map([["a", record], ["b", { ...record, regularHours: 6 }], ["c", record]]);
  assert.deepEqual(await computeOvertimeSplit(["a", "b"], "weekly_40", rows),
    { regularHours: 8.5, overtimeHours: 2 });
});

test("missing records, duplicate IDs, bad hours and mismatches fail the whole request", async () => {
  await assert.rejects(computeOvertimeSplit(["a"], "weekly_40"), /classified/);
  await assert.rejects(computeOvertimeSplit(["a", "a"], "weekly_40", new Map([["a", record]])), /duplicate/);
  for (const change of [{ userId: "other" }, { rule: "daily_8_weekly_40" },
    { regularHours: -1 }, { overtimeHours: Infinity }]) {
    const rows = new Map([["a", record], ["b", { ...record, ...change }]]);
    await assert.rejects(computeOvertimeSplit(["a", "b"], "weekly_40", rows));
  }
});
