/** Pure scoring on caller-supplied records. See ARCHITECTURE.md, Discovery. */
const keys = ["geography", "cause", "ask", "newGrantee", "unsolicited"] as const;
type FactorKey = typeof keys[number];

export interface FitFactor {
  key: string;
  weight: number;
  matched: boolean;
  reason: string;
}

export interface FitScore {
  total: number;
  longShot: boolean;
  factors: FitFactor[];
}

/** No implicit production weights or threshold. Provide a reviewed policy. */
export interface FitPolicy {
  weights: Record<FactorKey, number>;
  minimumNewGranteeShare: number;
}

function codes(value: unknown): string[] | null {
  if (!Array.isArray(value) || !value.length ||
      !value.every(code => typeof code === "string" && code.trim())) return null;
  return value.map(code => code.trim().toUpperCase());
}

function cents(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function fraction(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 8 });
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/**
 * Require all three profile inputs the factors consume, all five signals,
 * an approved funder and a policy. Unknown signals must not count as misses.
 * The adapter supplies the profile's typical ask as integer cents.
 */
export function scoreFunder(
  profile: Record<string, unknown>,
  funder: Record<string, unknown>,
  policy?: FitPolicy,
): FitScore | null {
  if (!policy || funder.curation_status !== "approved") return null;
  const { weights, minimumNewGranteeShare } = policy;
  if (!fraction(minimumNewGranteeShare) ||
      !keys.every(key => Number.isInteger(weights[key]) && weights[key] >= 0) ||
      keys.reduce((sum, key) => sum + weights[key], 0) !== 100)
    throw new RangeError("Expected five nonnegative whole weights totaling 100 and a share in [0, 1]");

  const states = codes(profile.service_states);
  const causes = codes(profile.cause_codes);
  const ask = profile.typical_ask_cents;
  const funded = codes(funder.states_funded);
  const interests = codes(funder.cause_codes);
  const { grant_size_min_cents: low, grant_size_max_cents: high,
    new_grantee_share: share, accepts_unsolicited: accepts } = funder;
  if (!states || !causes || !cents(ask) || ask === 0 || !funded || !interests ||
      !cents(low) || !cents(high) || low > high || !fraction(share) ||
      typeof accepts !== "boolean") return null;

  const state = states.find(code => funded.includes(code));
  const cause = causes.find(code => interests.includes(code));
  const inRange = ask >= low && ask <= high;
  const factor = (key: FactorKey, matched: boolean, reason: string): FitFactor =>
    ({ key, weight: weights[key], matched, reason });
  const factors = [
    factor("geography", !!state, state ? `Funds your service state ${state}.` : "No service states in common."),
    factor("cause", !!cause, cause ? `Supports your cause code ${cause}.` : "No cause codes in common."),
    factor("ask", inRange,
      `Your ${dollars.format(ask / 100)} ask is ${inRange ? "within" : "outside"} the typical ${dollars.format(low / 100)}–${dollars.format(high / 100)} range.`),
    factor("newGrantee", share >= minimumNewGranteeShare,
      `New grantees received ${percent.format(share)} of awards. The minimum is ${percent.format(minimumNewGranteeShare)}.`),
    factor("unsolicited", accepts,
      accepts ? "Accepts unsolicited applications." : "Does not accept unsolicited applications."),
  ];
  const total = factors.reduce((sum, item) => sum + (item.matched ? item.weight : 0), 0);
  return { total, longShot: total < 40, factors };
}

/** Callers must also scope caches by organization, funder and scoring policy. */
export function fitVersionKey(profileVersion: string, funderVersion: string): string {
  return JSON.stringify([profileVersion, funderVersion]);
}
