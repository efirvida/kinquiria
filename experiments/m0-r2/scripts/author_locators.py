#!/usr/bin/env python3
"""Round-2 locator authoring for one paper: cases/<slug>.spec.json -> cases/<slug>.cases.json.

Regions come from poppler word boxes (`pdftotext -bbox-layout`), independent of
GROBID, which later checks them. Page widths come from pdfinfo per page (nothing
about the paper is hardcoded).

Usage:  author_locators.py <slug>
"""

import hashlib
import html as html_lib
import json
import re
import subprocess
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PDF_FRAGMENT_SPEC = "http://tools.ietf.org/rfc/rfc3778"
WORD = re.compile(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</word>')


def norm(word: str) -> str:
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKC", word).lower())


def sha256(path: Path) -> str:
    return "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest()


def page_sizes(pdf: Path) -> dict[int, tuple[float, float]]:
    out = subprocess.run(["pdfinfo", "-f", "1", "-l", "9999", str(pdf)],
                         capture_output=True, text=True, check=True).stdout
    sizes = {}
    for line in out.splitlines():
        m = re.match(r"Page\s+(\d+) size:\s+([\d.]+) x ([\d.]+)", line)
        if m:
            sizes[int(m.group(1))] = (float(m.group(2)), float(m.group(3)))
    return sizes


def page_words(pdf: Path, page: int) -> list[dict]:
    html = subprocess.run(["pdftotext", "-bbox-layout", "-f", str(page), "-l", str(page), str(pdf), "-"],
                          capture_output=True, text=True, check=True).stdout
    words = []
    for x0, y0, x1, y1, text in WORD.findall(html):
        text = html_lib.unescape(text)
        words.append({"page": page, "text": text, "key": norm(text),
                      "box": [float(x0), float(y0), float(x1), float(y1)]})
    return [w for w in words if w["key"]]


def quote_keys(quote: str) -> list[str]:
    text = unicodedata.normalize("NFKC", quote)
    return [k for k in (norm(t) for t in text.split()) if k]


GAP = 12


def match(words: list[dict], keys: list[str]) -> list[dict]:
    """Best in-order match of the quote's tokens (round-1 matcher, unchanged)."""
    best: list[dict] = []
    best_score = (0, 0)
    for start in range(len(words)):
        for first in range(min(3, len(keys))):
            if words[start]["key"] != keys[first]:
                continue
            picked, j = [words[start]], start + 1
            for key in keys[first + 1:]:
                for k in range(j, min(len(words), j + GAP)):
                    if words[k]["key"] == key:
                        picked.append(words[k])
                        j = k + 1
                        break
                    if k + 1 < len(words) and words[k]["key"] + words[k + 1]["key"] == key:
                        picked += [words[k], words[k + 1]]
                        j = k + 2
                        break
            span = words.index(picked[-1], start) - start + 1
            score = (len(picked), -span)
            if score > best_score:
                best, best_score = picked, score
    return best


def blocks(picked: list[dict], page_width: float) -> list[list[dict]]:
    groups: list[list[dict]] = []
    for word in picked:
        column = 0 if (word["box"][0] + word["box"][2]) / 2 < page_width / 2 else 1
        if groups and (groups[-1][0]["page"], groups[-1][0]["column"]) == (word["page"], column):
            groups[-1].append(word | {"column": column})
        else:
            groups.append([word | {"column": column}])
    return groups


def viewrect(boxes: list[list[float]]) -> str:
    x0 = min(b[0] for b in boxes)
    y0 = min(b[1] for b in boxes)
    x1 = max(b[2] for b in boxes)
    y1 = max(b[3] for b in boxes)
    return f"{x0:.0f},{y0:.0f},{x1 - x0:.0f},{y1 - y0:.0f}"


def main() -> None:
    if len(sys_argv := __import__("sys").argv) != 2:
        raise SystemExit("usage: author_locators.py <slug>")
    slug = sys_argv[1]
    spec = json.loads((ROOT / "cases" / f"{slug}.spec.json").read_text())
    pdf = ROOT / "private" / f"{slug}-paper.pdf"
    sizes = page_sizes(pdf)
    asset_hash = sha256(pdf)
    out_cases = []
    for case in spec["cases"]:
        links = []
        for link in case["links"]:
            entry = {"id": link["id"], "relation": link["relation"]}
            words = [w for page in link["pages"] for w in page_words(pdf, page)]
            keys = quote_keys(link["quote"])
            picked = match(words, keys)
            entry["authoring"] = {"tool": "poppler pdftotext -bbox-layout",
                                  "matchedWords": len(picked), "quoteWords": len(keys)}
            selectors = []
            spans = []
            width = sizes.get(link["pages"][0], (595.276, 793.701))[0]
            for block in blocks(picked, width):
                written_page = link.get("authorPage", block[0]["page"])
                selectors.append({"type": "FragmentSelector", "conformsTo": PDF_FRAGMENT_SPEC,
                                  "value": f"page={written_page}&viewrect={viewrect([w['box'] for w in block])}"})
                first = next(i for i, w in enumerate(words) if w["box"] == block[0]["box"] and w["page"] == block[0]["page"])
                last = next(i for i, w in enumerate(words) if w["box"] == block[-1]["box"] and w["page"] == block[0]["page"])
                column = block[0]["column"]
                pw = sizes.get(block[0]["page"], (595.276, 793.701))[0]
                spans += [w["text"] for w in words[first:last + 1]
                          if w["page"] == block[0]["page"]
                          and (0 if (w["box"][0] + w["box"][2]) / 2 < pw / 2 else 1) == column]
            selectors.append({"type": "TextQuoteSelector", "exact": " ".join(spans)})
            if "authorPage" in link:
                entry["constructedError"] = f"page {link['authorPage']} written instead of {link['pages'][0]}"
            entry["locator"] = {"assetId": asset_hash, "selectors": selectors}
            links.append(entry)
        out_cases.append({key: case[key] for key in ("id", "design", "constructed", "claim", "scope")
                          if key in case} | {"links": links})
    out = ROOT / "cases" / f"{slug}.cases.json"
    out.write_text(json.dumps({"assets": {"v1": asset_hash}, "cases": out_cases},
                              indent=2, ensure_ascii=False) + "\n")
    print(json.dumps({c["id"]: [l.get("authoring") for l in c["links"]] for c in out_cases}))


if __name__ == "__main__":
    main()
