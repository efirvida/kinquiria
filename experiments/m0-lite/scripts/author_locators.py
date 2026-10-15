#!/usr/bin/env python3
"""Turn cases/spec.json into cases/cases.json with W3C Web Annotation locators.

Regions come from poppler word boxes (`pdftotext -bbox-layout`), deliberately
independent of GROBID, which later checks them. The recorded quote is the
matched words as poppler reads them, ligatures and line-break hyphens included,
which is what copy-paste from a PDF viewer yields.
"""

import hashlib
import json
import re
import subprocess
import html as html_lib
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPEC = ROOT / "cases" / "spec.json"
OUT = ROOT / "cases" / "cases.json"
PDF_FRAGMENT_SPEC = "http://tools.ietf.org/rfc/rfc3778"
PAGE_WIDTH = 595.276  # points, from asset.json
WORD = re.compile(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</word>')


def norm(word: str) -> str:
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKC", word).lower())


def sha256(path: Path) -> str:
    return "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest()


def page_words(pdf: Path, page: int) -> list[dict]:
    html = subprocess.run(["pdftotext", "-bbox-layout", "-f", str(page), "-l", str(page), str(pdf), "-"],
                          capture_output=True, text=True, check=True).stdout
    # poppler does not escape '&' or '<' inside words, so its XHTML is not
    # well-formed XML; read the word elements with a regular expression.
    words = []
    for x0, y0, x1, y1, text in WORD.findall(html):
        text = html_lib.unescape(text)
        words.append({"page": page, "text": text, "key": norm(text), "box": [float(x0), float(y0), float(x1), float(y1)]})
    return [w for w in words if w["key"]]


def quote_keys(quote: str) -> list[str]:
    text = unicodedata.normalize("NFKC", quote)
    return [k for k in (norm(t) for t in text.split()) if k]


GAP = 12  # words a match may skip between two quote tokens (headers, captions, line breaks)


def match(words: list[dict], keys: list[str]) -> list[dict]:
    """Best in-order match of the quote's tokens.

    Tolerates skipped page words (running headers), quote tokens missing from the
    page (transcription differences such as `M0` versus `M 0`), and hyphenated
    words split by poppler ("con-", "vergence"). Candidates are ranked by matched
    tokens, then by the tightest span, so a stray earlier "the" cannot start it.
    """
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
    """Split matched words into one block per page and column, in reading order."""
    groups: list[list[dict]] = []
    for word in picked:
        column = 0 if (word["box"][0] + word["box"][2]) / 2 < page_width / 2 else 1
        tag = (word["page"], column)
        if groups and (groups[-1][0]["page"], groups[-1][0]["column"]) == tag:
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
    spec = json.loads(SPEC.read_text())
    assets = {"v1": ROOT / "private" / "paper.pdf", "v2": ROOT / "private" / "paper-v2.pdf"}
    hashes = {name: sha256(path) for name, path in assets.items() if path.exists()}
    out_cases = []
    for case in spec["cases"]:
        links = []
        for link in case["links"]:
            entry = {"id": link["id"], "relation": link["relation"]}
            if "target" in link:
                entry["locator"] = None
                entry["expressivenessGap"] = (
                    f"Evidence lives in {link['target']}, a run output. The Locator contract requires a PDF "
                    "FragmentSelector, so a non-PDF asset cannot be located without a hack."
                )
                entry["target"] = link["target"]
                links.append(entry)
                continue
            asset_name = link.get("asset", "v1")
            pdf = assets[asset_name]
            selectors = []
            if "region" in link:
                selectors.append({"type": "FragmentSelector", "conformsTo": PDF_FRAGMENT_SPEC,
                                  "value": f"page={link['pages'][0]}&viewrect={link['region']}"})
                entry["regionSource"] = link["regionSource"]
            else:
                words = [w for page in link["pages"] for w in page_words(pdf, page)]
                keys = quote_keys(link["quote"])
                picked = match(words, keys)
                entry["authoring"] = {"tool": "poppler pdftotext -bbox-layout",
                                      "matchedWords": len(picked), "quoteWords": len(keys)}
                spans = []
                for block in blocks(picked, PAGE_WIDTH):
                    written_page = link.get("authorPage", block[0]["page"])
                    selectors.append({"type": "FragmentSelector", "conformsTo": PDF_FRAGMENT_SPEC,
                                      "value": f"page={written_page}&viewrect={viewrect([w['box'] for w in block])}"})
                    # The contiguous text of the block, as copy-paste yields it,
                    # including words the matcher skipped but not other blocks.
                    first = next(i for i, w in enumerate(words) if w["box"] == block[0]["box"] and w["page"] == block[0]["page"])
                    last = next(i for i, w in enumerate(words) if w["box"] == block[-1]["box"] and w["page"] == block[-1]["page"])
                    column = block[0]["column"]
                    spans += [w["text"] for w in words[first:last + 1]
                              if w["page"] == block[0]["page"]
                              and (0 if (w["box"][0] + w["box"][2]) / 2 < PAGE_WIDTH / 2 else 1) == column]
                selectors.append({"type": "TextQuoteSelector", "exact": " ".join(spans)})
                if "authorPage" in link:
                    entry["constructedError"] = f"page {link['authorPage']} written instead of {link['pages'][0]}"
            entry["locator"] = {"assetId": hashes[asset_name], "selectors": selectors}
            links.append(entry)
        out_cases.append({key: case[key] for key in ("id", "design", "constructed", "claim")} | {"links": links})
    OUT.write_text(json.dumps({"assets": hashes, "cases": out_cases}, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps({c["id"]: [l.get("authoring") for l in c["links"]] for c in out_cases}))


if __name__ == "__main__":
    main()
