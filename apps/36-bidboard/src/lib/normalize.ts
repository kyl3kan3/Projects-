import type { BidKind, MappingStatus } from "../db/schema";

export interface MappingSuggestion {
  bidLineId: string;
  bidFormLineId: string;
  confidence: number;
}

export interface MappingInput {
  kind: BidKind;
  tradePackageId: string;
  lines: readonly {
    id: string;
    rawDescription: string;
    mappingStatus: MappingStatus;
    bidFormLineId: string | null;
  }[];
  formLines: readonly { id: string; tradePackageId: string; description: string }[];
  /** Opt in to approximate suggestions with a caller-selected cutoff in (0, 1]. */
  minimumOverlap?: number;
}

function terms(text: string) {
  // Keep dimensions, signs, punctuation and unit markers intact.
  const normalized = text.trim().toLowerCase().replace(/\s+/gu, " ");
  return { normalized, tokens: new Set(normalized.split(" ")) };
}

/**
 * Preview suggestions for a single bid. Never changes mappings or prices.
 * A score measures token overlap, not the probability of a correct match.
 * Portal, manual and lump-sum rows stay outside this review queue.
 */
export async function suggestMappings(input?: MappingInput): Promise<MappingSuggestion[]> {
  if (!input || input.kind !== "itemized") return [];
  const { lines, formLines, minimumOverlap, tradePackageId } = input;
  if (!tradePackageId.trim()) throw new Error("Missing trade package");
  if (minimumOverlap !== undefined && !(Number.isFinite(minimumOverlap) &&
      minimumOverlap > 0 && minimumOverlap <= 1)) throw new RangeError("Invalid overlap cutoff");

  const candidates = formLines
    .filter(line => line.tradePackageId === tradePackageId)
    .map(line => ({ id: line.id, ...terms(line.description) }))
    .filter(line => line.normalized);
  const suggestions: MappingSuggestion[] = [];
  for (const line of lines) {
    if (line.mappingStatus !== "unmapped" || line.bidFormLineId !== null) continue;
    const raw = terms(line.rawDescription);
    if (!raw.normalized) continue;

    const exact = candidates.filter(item => item.normalized === raw.normalized);
    if (exact.length) {
      if (exact.length === 1)
        suggestions.push({ bidLineId: line.id, bidFormLineId: exact[0].id, confidence: 1 });
      continue;
    }
    if (minimumOverlap === undefined) continue;

    let best: MappingSuggestion | undefined;
    let tied = false;
    for (const item of candidates) {
      let shared = 0;
      for (const token of raw.tokens) if (item.tokens.has(token)) shared++;
      const confidence = shared / (raw.tokens.size + item.tokens.size - shared);
      if (confidence < minimumOverlap) continue;
      if (!best || confidence > best.confidence) {
        best = { bidLineId: line.id, bidFormLineId: item.id, confidence };
        tied = false;
      } else if (confidence === best.confidence) {
        tied = true;
      }
    }
    if (best && !tied) suggestions.push(best);
  }
  return suggestions;
}
