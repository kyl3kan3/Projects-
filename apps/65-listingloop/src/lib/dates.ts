/**
 * Date-only calculations, independent of the server timezone. Supply the
 * account's scoped calendar of observed ISO dates. Offsets exclude the anchor.
 * Calendar offsets count every day. Holiday observance rolls a landing holiday
 * forward. Business offsets count eligible weekdays in the requested direction.
 */
export interface DateRule {
  anchor: "contract_date" | "acceptance_date" | "closing_date";
  offsetDays: number;
  businessDays: boolean;
  observeHolidays: boolean;
}

export interface ComputedDate {
  key: string;
  label: string;
  dueOn: string;
  sentence: string;
}

type Task = { key: string; label: string; dateRule?: DateRule };
const DAY = 86_400_000;
const firstDay = Date.parse("0001-01-01");
const lastDay = Date.parse("9999-12-31");

function civilDate(value: string): number {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new RangeError("Expected a date in YYYY-MM-DD format");
  const date = Date.parse(value);
  if (!Number.isFinite(date) || date < firstDay || iso(date) !== value)
    throw new RangeError("Invalid calendar date");
  return date;
}

function iso(day: number): string {
  if (day < firstDay || day > lastDay) throw new RangeError("Date outside supported range");
  return new Date(day).toISOString().slice(0, 10);
}

export function computeDate(
  rule: DateRule,
  anchors: Record<string, string>,
  holidays: ReadonlySet<string>,
): { dueOn: string; sentence: string } {
  const { anchor, offsetDays, businessDays, observeHolidays } = rule;
  if (!["contract_date", "acceptance_date", "closing_date"].includes(anchor) ||
      !Number.isSafeInteger(offsetDays) || typeof businessDays !== "boolean" ||
      typeof observeHolidays !== "boolean") throw new RangeError("Invalid date rule");

  let day = civilDate(anchors[anchor]);
  const target = day + offsetDays * DAY;
  if (target < firstDay || target > lastDay) throw new RangeError("Offset outside calendar");
  if (observeHolidays) for (const date of holidays) civilDate(date);

  const observed: string[] = [];
  function eligible(): boolean {
    const date = iso(day);
    const weekday = new Date(day).getUTCDay();
    if (businessDays && (weekday === 0 || weekday === 6)) return false;
    if (observeHolidays && holidays.has(date)) {
      observed.push(date);
      return false;
    }
    return true;
  }

  if (businessDays && offsetDays !== 0) {
    const step = Math.sign(offsetDays) * DAY;
    let remaining = Math.abs(offsetDays);
    while (remaining > 0) {
      day += step;
      if (eligible()) remaining--;
    }
  } else {
    day = target;
    while (!eligible()) day += DAY;
  }

  const count = Math.abs(offsetDays);
  const operation = offsetDays < 0 ? "−" : "+";
  const unit = businessDays ? "business" : "calendar";
  const holidayNote = observed.length ? ` (observed holidays ${observed.join(", ")})` : "";
  const roll = offsetDays === 0 && day !== target ? " rolled forward" : "";
  return {
    dueOn: iso(day),
    sentence: `${anchor.replace("_", " ")} ${operation} ${count} ${unit} day${count === 1 ? "" : "s"}${roll}${holidayNote}`,
  };
}

function byKey<T extends { key: string }>(rows: readonly T[]): Map<string, T> {
  const index = new Map<string, T>();
  for (const row of rows) {
    if (!row.key.trim() || index.has(row.key)) throw new Error("Missing or duplicate date key");
    index.set(row.key, row);
  }
  return index;
}

export function computeAll(
  template: { tasks: readonly Task[] },
  anchors: Record<string, string>,
  holidays: ReadonlySet<string>,
): ComputedDate[] {
  const result: ComputedDate[] = [];
  for (const { key, label, dateRule } of byKey(template.tasks).values()) {
    if (dateRule) result.push({ key, label, ...computeDate(dateRule, anchors, holidays) });
  }
  return result;
}

/** Compare two calculations on the same template before an anchor edit. */
export function diffDates(
  oldDates: ComputedDate[],
  newDates: ComputedDate[],
): Array<{ key: string; oldDue: string; newDue: string; reason: string }> {
  const previous = byKey(oldDates);
  const next = byKey(newDates);
  if (previous.size !== next.size) throw new Error("Date keys changed");
  const changes = [];
  for (const { key, dueOn, sentence } of next.values()) {
    const old = previous.get(key);
    if (!old) throw new Error("Date keys changed");
    if (old.dueOn !== dueOn)
      changes.push({ key, oldDue: old.dueOn, newDue: dueOn, reason: sentence });
  }
  return changes;
}
