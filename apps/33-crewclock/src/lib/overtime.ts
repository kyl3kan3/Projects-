import type { OvertimeRule } from "../db/schema";

export interface WeekProjection {
  userId: string;
  weekStart: Date;
  hoursToDate: number;
  projectedHours: number;
  thresholdHours: number;
}

export interface OvertimeSplit {
  regularHours: number;
  overtimeHours: number;
}

/**
 * The caller resolves local week boundaries and actual time worked, including
 * any running entry. Each remaining weekday has four weekly samples, oldest
 * first. Missing data must not silently turn into hours worked or days off.
 */
export interface ProjectionInputs {
  hoursToDate: number;
  thresholdHours: number;
  remainingWeekdays: readonly {
    weekday: number; // 0 (Sunday) through 6 (Saturday)
    trailingHours: readonly [number, number, number, number];
  }[];
}

function hours(value: number): number {
  if (!Number.isFinite(value) || value < 0) throw new RangeError("Invalid hours");
  return value;
}

/** Informational projection only. Does not authorize pay or dispatch alerts. */
export async function projectWeekHours(
  userId: string,
  weekStart: Date,
  input?: ProjectionInputs,
): Promise<WeekProjection> {
  if (!input) throw new Error("Resolved worker schedule and history required");
  if (!userId.trim() || !Number.isFinite(weekStart.getTime()))
    throw new Error("Invalid worker or week");
  const hoursToDate = hours(input.hoursToDate);
  const thresholdHours = hours(input.thresholdHours);
  if (!thresholdHours) throw new RangeError("Expected a positive alert threshold");

  let projectedHours = hoursToDate;
  const seen = new Set<number>();
  for (const { weekday, trailingHours } of input.remainingWeekdays) {
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6 || seen.has(weekday))
      throw new RangeError("Missing or duplicate weekday");
    seen.add(weekday);
    if (trailingHours.length !== 4) throw new RangeError("Four weekly samples required");
    let total = 0;
    for (const sample of trailingHours) total += hours(sample);
    projectedHours += total / 4;
  }
  return { userId, weekStart: new Date(weekStart), hoursToDate,
    projectedHours: hours(projectedHours), thresholdHours };
}

export interface ClassifiedEntry extends OvertimeSplit {
  userId: string;
  rule: OvertimeRule;
}

/**
 * Aggregate previously classified entries for a single worker. IDs alone
 * carry no durations. Never infer a split, round time, or mix workers/rules.
 * Classification, local-week allocation and payroll export are separate.
 */
export async function computeOvertimeSplit(
  entryIds: string[],
  rule: OvertimeRule,
  classified?: ReadonlyMap<string, ClassifiedEntry>,
): Promise<OvertimeSplit> {
  if (!["weekly_40", "daily_8_weekly_40", "none"].includes(rule))
    throw new Error("Unknown overtime rule");
  let regularHours = 0;
  let overtimeHours = 0;
  let userId: string | undefined;
  const seen = new Set<string>();
  for (const id of entryIds) {
    if (!id.trim() || seen.has(id)) throw new Error("Missing or duplicate entry ID");
    seen.add(id);
    const entry = classified?.get(id);
    if (!entry) throw new Error("A classified record is required for every entry ID");
    userId ??= entry.userId;
    if (!userId?.trim() || entry.userId !== userId || entry.rule !== rule)
      throw new Error("Worker or rule mismatch");
    if (rule === "none" && entry.overtimeHours !== 0)
      throw new Error("Classification contradicts the selected rule");
    regularHours += hours(entry.regularHours);
    overtimeHours += hours(entry.overtimeHours);
  }
  return { regularHours: hours(regularHours), overtimeHours: hours(overtimeHours) };
}
