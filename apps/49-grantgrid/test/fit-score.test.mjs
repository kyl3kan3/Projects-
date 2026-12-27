import { test } from "node:test";
import assert from "node:assert/strict";
import * as scores from "../src/lib/fit-score.ts";
const { scoreFunder, fitVersionKey } = scores;

// Illustrative fixture only. The application must supply its own approved policy.
const policy = {
  weights: { geography: 25, cause: 25, ask: 20, newGrantee: 15, unsolicited: 15 },
  minimumNewGranteeShare: 0.3,
};
const profile = { service_states: ["oh"], cause_codes: ["YOUTH"], typical_ask_cents: 1_000_000 };
const funder = {
  curation_status: "approved", states_funded: ["OH"], cause_codes: [" youth "],
  grant_size_min_cents: 500_000, grant_size_max_cents: 2_500_000,
  new_grantee_share: 0.38, accepts_unsolicited: false,
};

test("the documented Ohio youth example has five visible reasons and a reproducible total", () => {
  const result = scoreFunder(profile, funder, policy);
  assert.equal(result.total, 85);
  assert.equal(result.longShot, false);
  assert.deepEqual(result.factors.map(f => [f.key, f.weight, f.matched]), [
    ["geography", 25, true], ["cause", 25, true], ["ask", 20, true],
    ["newGrantee", 15, true], ["unsolicited", 15, false],
  ]);
  for (const factor of result.factors) assert.ok(factor.reason.length > 10);
  assert.match(result.factors[2].reason, /10,000\.00/);
  assert.match(result.factors[3].reason, /38%/);
});

test("thin profiles, missing policy, unapproved funders and unknown signals withhold scores", () => {
  assert.equal(scoreFunder({}, {}), null);
  assert.equal(scoreFunder(profile, funder), null);
  for (const change of [{ service_states: [] }, { cause_codes: [" "] }, { typical_ask_cents: -1 }])
    assert.equal(scoreFunder({ ...profile, ...change }, funder, policy), null);
  for (const change of [{ curation_status: "proposed" }, { curation_status: "retired" },
    { accepts_unsolicited: null }, { new_grantee_share: 1.1 }, { grant_size_min_cents: 3_000_000 }])
    assert.equal(scoreFunder(profile, { ...funder, ...change }, policy), null);
});

test("grant band and share boundaries are inclusive and only totals under 40 are long shots", () => {
  for (const typical_ask_cents of [500_000, 2_500_000])
    assert.equal(scoreFunder({ ...profile, typical_ask_cents }, funder, policy).factors[2].matched, true);
  const partial = { ...funder, cause_codes: ["ARTS"], grant_size_max_cents: 900_000 };
  const boundary = scoreFunder(profile, { ...partial, new_grantee_share: 0.3 }, policy);
  assert.equal(boundary.total, 40);
  assert.equal(boundary.longShot, false);
  assert.equal(scoreFunder(profile, { ...partial, new_grantee_share: 0.29 }, policy).longShot, true);
});

test("policy errors fail explicitly and cache keys distinguish changed records", () => {
  assert.throws(() => scoreFunder(profile, funder, { ...policy, minimumNewGranteeShare: -1 }), RangeError);
  assert.throws(() => scoreFunder(profile, funder,
    { ...policy, weights: { ...policy.weights, ask: 19 } }), RangeError);
  assert.notEqual(fitVersionKey("a|b", "c"), fitVersionKey("a", "b|c"));
  assert.notEqual(fitVersionKey("1", "2"), fitVersionKey("2", "2"));
});
