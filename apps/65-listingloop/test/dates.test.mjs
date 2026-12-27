import { test } from "node:test";
import assert from "node:assert/strict";
import * as dates from "../src/lib/dates.ts";
const { computeDate, computeAll, diffDates } = dates;

const rule = { anchor: "contract_date", offsetDays: 1, businessDays: true, observeHolidays: true };
const date = (start, n, holidays = [], options = {}) =>
  computeDate({ ...rule, offsetDays: n, ...options }, { contract_date: start }, new Set(holidays));

test("calendar offsets cross months, leap day and year ends without timezone drift", () => {
  for (const [start, n, expected] of [
    ["2024-02-28", 1, "2024-02-29"], ["2023-02-28", 1, "2023-03-01"],
    ["2026-12-31", 1, "2027-01-01"], ["2024-03-01", -1, "2024-02-29"],
    ["2026-06-05", 1, "2026-06-06"], ["2026-06-02", 3, "2026-06-05"],
  ]) assert.equal(date(start, n, [], { businessDays: false }).dueOn, expected);
});

test("business offsets exclude anchor, roll zero forward and count backward from closing", () => {
  assert.equal(date("2026-06-05", 1).dueOn, "2026-06-08");
  assert.equal(date("2026-06-08", -1).dueOn, "2026-06-05");
  assert.equal(date("2026-06-06", 0).dueOn, "2026-06-08");
  assert.equal(date("2026-06-05", 0).dueOn, "2026-06-05");
});

test("adjacent holidays count once and rules can explicitly ignore them", () => {
  const days = ["2026-06-08", "2026-06-09"];
  const hit = date("2026-06-05", 1, days);
  assert.equal(hit.dueOn, "2026-06-10");
  assert.match(hit.sentence, /1 business day.*2026-06-08.*2026-06-09/);
  assert.equal(date("2026-06-10", -1, days).dueOn, "2026-06-05");
  assert.equal(date("2026-06-05", 1, days, { observeHolidays: false }).dueOn, "2026-06-08");
  assert.equal(date("2026-06-05", 3, days, { businessDays: false }).dueOn, "2026-06-10");
  assert.equal(date("2026-06-05", 5, days, { businessDays: false }).dueOn, "2026-06-10");
});

test("eleven-date template previews only moved dates by key and leaves inputs alone", () => {
  const tasks = Array.from({ length: 11 }, (_, i) => ({
    key: String(i), label: "Task " + i,
    dateRule: i === 0 ? rule : { ...rule, anchor: "closing_date", offsetDays: -i },
  }));
  tasks.push({ key: "undated", label: "Undated" });
  const calculate = contract_date => computeAll({ tasks },
    { contract_date, closing_date: "2026-08-31" }, new Set(["2026-06-08"]));
  const a = calculate("2026-06-04");
  const b = calculate("2026-06-05");
  assert.equal(a.length, 11);
  assert.deepEqual(diffDates(a, [...b].reverse()), [
    { key: "0", oldDue: "2026-06-05", newDue: "2026-06-09", reason: b[0].sentence },
  ]);
  assert.deepEqual(diffDates(a, a), []);
  assert.throws(() => diffDates(a, b.slice(1)), /keys/);
  assert.throws(() => diffDates(a, [...b, b[0]]), /duplicate/);
});

test("invalid dates, absent anchors and offsets outside the supported range fail explicitly", () => {
  for (const d of ["2026-02-29", "2026-04-31", "2026-06-05T10:00:00Z", undefined])
    assert.throws(() => date(d, 1), RangeError);
  for (const n of [NaN, 1.5, Infinity, Number.MAX_SAFE_INTEGER])
    assert.throws(() => date("2026-12-31", n), RangeError);
  assert.throws(() => date("2026-06-01", 1, ["bad-date"]), RangeError);
  assert.throws(() => date("9999-12-31", 1), RangeError);
});
