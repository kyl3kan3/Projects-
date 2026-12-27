import { test } from "node:test";
import assert from "node:assert/strict";
import { suggestMappings } from "../src/lib/normalize.ts";

const raw = Object.freeze({
  id: "line", rawDescription: "Temp   power", mappingStatus: "unmapped", bidFormLineId: null,
});
const form = (description, id = "a", tradePackageId = "trade") => ({ id, tradePackageId, description });
const bid = Object.freeze({
  kind: "itemized", tradePackageId: "trade", lines: [raw], formLines: [form("temp power ")],
});

test("exact matches remain suggestions and are scoped to one trade package", async () => {
  const input = { ...bid, formLines: [form("Temp power", "b", "other"), ...bid.formLines] };
  const before = structuredClone(input);
  assert.deepEqual(await suggestMappings(input), [{ bidLineId: "line", bidFormLineId: "a", confidence: 1 }]);
  assert.deepEqual(input, before);
  assert.deepEqual(await suggestMappings(), []);
});

test("blank descriptions, pre-mapped rows and lump sums get no suggestions", async () => {
  for (const change of [{ mappingStatus: "matched" }, { mappingStatus: "manual" },
    { bidFormLineId: "prior" }, { rawDescription: "  " }])
    assert.deepEqual(await suggestMappings({ ...bid, lines: [{ ...raw, ...change }] }), []);
  assert.deepEqual(await suggestMappings({ ...bid, kind: "lump_sum" }), []);
});

test("whole-token prefixes and reordered tokens require explicit opt-in", async () => {
  for (const description of ["temp power poles", "power poles temp"]) {
    const input = { ...bid, formLines: [form(description)] };
    assert.deepEqual(await suggestMappings(input), []);
    assert.deepEqual(await suggestMappings({ ...input, minimumOverlap: 0.7 }), []);
    assert.deepEqual(await suggestMappings({ ...input, minimumOverlap: 0.5 }),
      [{ bidLineId: "line", bidFormLineId: "a", confidence: 2 / 3 }]);
  }
});

test("ambiguous exact and approximate ties are withheld independent of input order", async () => {
  for (const forms of [[form("temp power"), form("Temp Power", "b")],
    [form("temp power poles"), form("temp power trench", "b")]]) {
    for (const formLines of [forms, [...forms].reverse()])
      assert.deepEqual(await suggestMappings({ ...bid, formLines, minimumOverlap: 0.5 }), []);
  }
});

test("punctuation stays significant and invalid cutoffs fail closed", async () => {
  const input = { ...bid, lines: [{ ...raw, rawDescription: "1/2 pipe" }], formLines: [form("1-2 pipe")] };
  assert.deepEqual(await suggestMappings(input), []);
  for (const minimumOverlap of [0, 1.1, NaN])
    await assert.rejects(suggestMappings({ ...input, minimumOverlap }), RangeError);
});
