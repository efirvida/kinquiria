/** Matching a found record with an included study, and the counts: no network, tested alone. */
export const doiKey = (value) => (value ?? "").toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "").trim() || undefined;
export const workKey = (value) => /W\d+/i.exec(value ?? "")?.[0].toUpperCase();
export const titleKey = (value) => {
  const key = (value ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/<[^>]+>/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return key.length >= 20 ? key : undefined;
};
/** `studies`: what the review included. `found`: per provider, per query, its records in order. */
export function score(studies, found) {
  const known = studies.filter((s) => s.doi || s.openalex || s.title);
  const by = new Map();
  known.forEach((s, n) => {
    for (const key of [doiKey(s.doi), workKey(s.openalex), titleKey(s.title)]) if (key && !by.has(key)) by.set(key, n);
  });
  const best = new Map();
  const seen = new Set();
  const providers = {};
  for (const { provider, records } of found) {
    const own = (providers[provider] ??= { records: 0, found: new Set() });
    records.forEach((r, i) => {
      const keys = [doiKey(r.doi), workKey(r.openalex), titleKey(r.title)].filter(Boolean);
      own.records++;
      const n = keys.map((k) => by.get(k)).find((v) => v !== undefined);
      if (n !== undefined) own.found.add(n);
      if (n !== undefined) best.set(n, Math.min(best.get(n) ?? Infinity, i + 1));
      seen.add(n !== undefined ? `#${n}` : (keys[0] ?? JSON.stringify(r)));
    });
  }
  const within = (k) => [...best.values()].filter((rank) => rank <= k).length;
  return {
    included: studies.length, unresolvable: studies.length - known.length, known: known.length,
    found: best.size, distinctRecords: seen.size, within: { 25: within(25), 100: within(100), 500: within(500) },
    providers: Object.fromEntries(Object.entries(providers).map(([k, v]) => [k, { records: v.records, found: v.found.size }])),
    onlyBy: Object.fromEntries(Object.entries(providers).map(([k, v]) => [k, [...v.found].filter((n) => !Object.entries(providers).some(([o, w]) => o !== k && w.found.has(n))).length])),
    missed: known.filter((_, n) => !best.has(n)),
  };
}
