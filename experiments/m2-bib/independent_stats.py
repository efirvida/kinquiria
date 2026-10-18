"""Independent counts over a .bib, written without packages/library, to freeze expectations
before the importer runs. Usage: python3 -I independent_stats.py <bib>"""
import json, re, sys, hashlib, collections

text = open(sys.argv[1], encoding="utf-8").read()
entries = []
for m in re.finditer(r"^@(\w+)\s*\{\s*([^,\s]+)\s*,", text, re.M):
    start = m.end(); depth = 1; i = start
    while i < len(text) and depth:
        depth += {"{": 1, "}": -1}.get(text[i], 0); i += 1
    body = text[start:i - 1]
    def field(name):
        f = re.search(r"(?im)^\s*" + name + r"\s*=\s*[{\"](.*?)[}\"]\s*,?\s*$", body)
        return f.group(1).strip() if f else None
    entries.append({"type": m.group(1).lower(), "key": m.group(2), "doi": field("doi"), "title": field("title")})

norm_doi = lambda d: re.sub(r"^(https?://(dx\.)?doi\.org/|doi:)", "", d.strip().lower()) if d else None
norm_title = lambda t: re.sub(r"[^a-z0-9]", "", t.lower()) if t else None
keys = collections.Counter(e["key"] for e in entries)
dois = collections.defaultdict(list)
titles = collections.defaultdict(list)
for e in entries:
    if norm_doi(e["doi"]): dois[norm_doi(e["doi"])].append(e["key"])
    if norm_title(e["title"]): titles[norm_title(e["title"])].append(e["key"])
out = {
    "sha256": hashlib.sha256(open(sys.argv[1], "rb").read()).hexdigest(),
    "entries": len(entries),
    "types": dict(collections.Counter(e["type"] for e in entries).most_common()),
    "duplicateKeys": {k: n for k, n in keys.items() if n > 1},
    "withDoi": sum(1 for e in entries if norm_doi(e["doi"])),
    "distinctDois": len(dois),
    "sharedDoi": {d: ks for d, ks in dois.items() if len(ks) > 1},
    "sharedNormalizedTitleWithoutSharedDoi": {t[:60]: ks for t, ks in titles.items() if len(ks) > 1 and len({norm_doi(e["doi"]) for e in entries if e["key"] in ks}) != 1},
    "withoutDoi": sum(1 for e in entries if not norm_doi(e["doi"])),
}
print(json.dumps(out, indent=1, ensure_ascii=False))
