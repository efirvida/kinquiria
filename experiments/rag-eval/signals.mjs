// Pure helpers for the follow-up analyses: AUC, thresholds, normalisation, and the score-based fusions.

/** Area under the ROC curve: P(positive score > negative score), ties count 1/2. `high` = evidence. */
export function auc(pos, neg) {
  if (!pos.length || !neg.length) return null;
  let wins = 0;
  for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

/** Threshold t (declare evidence when score >= t) with the fewest errors on the labelled scores; ties go to the midpoint. */
export function bestThreshold(pos, neg) {
  const all = [...new Set([...pos, ...neg])].sort((a, b) => a - b);
  const cands = [all[0] - 1e-9, ...all.slice(1).map((v, i) => (v + all[i]) / 2), all.at(-1) + 1e-9];
  let best = null;
  for (const t of cands) {
    const falseReject = pos.filter((s) => s < t).length;
    const falseAccept = neg.filter((s) => s >= t).length;
    const errors = falseReject + falseAccept;
    if (!best || errors < best.errors) best = { threshold: t, falseReject, falseAccept, errors };
  }
  return best;
}

/** Leave-one-out errors of the rule "fit the best threshold on the other queries, apply it to this one". */
export function looErrors(pos, neg) {
  let falseReject = 0, falseAccept = 0;
  pos.forEach((s, i) => { const t = bestThreshold(pos.filter((_, j) => j !== i), neg).threshold; if (s < t) falseReject++; });
  neg.forEach((s, i) => { const t = bestThreshold(pos, neg.filter((_, j) => j !== i)).threshold; if (s >= t) falseAccept++; });
  return { falseReject, falseAccept, errors: falseReject + falseAccept };
}

export const mean = (a) => a.reduce((t, x) => t + x, 0) / a.length;
export const sd = (a) => Math.sqrt(mean(a.map((x) => (x - mean(a)) ** 2)));

/** Min-max normalisation to [0, 1]; a constant list maps to 0. */
export function minmax(values) {
  const lo = Math.min(...values), hi = Math.max(...values);
  return values.map((v) => (hi === lo ? 0 : (v - lo) / (hi - lo)));
}

/** z-score of x against a null sample. */
export const zscore = (x, nullSample) => (x - mean(nullSample)) / (sd(nullSample) || 1);

/** Percentile rank in (0, 1]: share of the list that is <= the value (ties share the higher rank). */
export const percentileRanks = (values) => values.map((v) => values.filter((w) => w <= v).length / values.length);

/** Share of `terms` that occur in `texts` (words, lower-cased, compared exactly). */
export function termShare(terms, texts) {
  if (!terms.length) return 0;
  const words = new Set(texts.flatMap((t) => (t.match(/[\p{L}\p{N}]+/gu) ?? []).map((w) => w.toLowerCase())));
  return terms.filter((t) => words.has(t)).length / terms.length;
}

const byScore = (a, b) => b.score - a.score || a.id - b.id;

/** Convex combination: lambda * minmax(vector) + (1 - lambda) * minmax(lexical); an id missing from a list scores 0 there. */
export function convex(vec, lex, lambda) {
  const norm = (list) => new Map(list.map((h, i) => [h.id, minmax(list.map((x) => x.score))[i]]));
  const v = norm(vec), l = norm(lex);
  const ids = new Set([...v.keys(), ...l.keys()]);
  return [...ids].map((id) => ({ id, score: lambda * (v.get(id) ?? 0) + (1 - lambda) * (l.get(id) ?? 0) })).sort(byScore);
}

/** Vector-first with lexical rescue: only the vector top-k is ranked; a chunk also in the lexical list gets +boost on its cosine. */
export function vectorFirst(vec, lexIds, boost, k = 30) {
  const lex = new Set(lexIds);
  return vec.slice(0, k).map((h) => ({ id: h.id, score: h.score + (lex.has(h.id) ? boost : 0) })).sort(byScore);
}
