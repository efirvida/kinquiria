#!/usr/bin/env python3
"""Locator-validity observations for M0-lite (procedure locator-validity.adr-0006, v1 and v2).

For every PDF locator in cases/cases.json, observe:
  - structure: asset hash, page range, rectangles inside the page;
  - quote: in-region | elsewhere | nowhere | absent, against GROBID sentence coordinates;
  - baseline: the naive verbatim gate of the reverted spike (exact quote in pdftotext of the locator pages).

Writes results/locator-observations.json. Outcomes are decided by
packages/core decideLocatorValidity in scripts/decide.mjs, not here.
"""

import hashlib
import json
import re
import subprocess
import sys
import unicodedata
import xml.etree.ElementTree as ET
from difflib import SequenceMatcher
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NS = {"t": "http://www.tei-c.org/ns/1.0"}
PAGE_W, PAGE_H, PAGES = 595.276, 793.701, 14
THRESHOLD = 0.85
ASSETS = {"v1": ROOT / "private" / "paper.pdf", "v2": ROOT / "private" / "paper-v2.pdf"}


def tokens(text: str) -> list[str]:
    text = unicodedata.normalize("NFKC", text)
    text = re.sub(r"(\w)-\s+(\w)", r"\1\2", text)
    return re.findall(r"[a-z0-9]+", text.lower())


def sha256(path: Path) -> str:
    return "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest()


def load_sentences() -> list[dict]:
    root = ET.parse(ROOT / "private" / "grobid.tei.xml").getroot()
    sentences = []
    for s in root.findall(".//t:s", NS):
        boxes = []
        for part in s.get("coords").split(";"):
            page, x, y, w, h = part.split(",")
            boxes.append((int(page), float(x), float(y), float(w), float(h)))
        sentences.append({"tokens": tokens("".join(s.itertext())), "boxes": boxes})
    return sentences


def parse_fragment(value: str) -> tuple[int, tuple[float, float, float, float] | None]:
    params = dict(part.split("=", 1) for part in value.split("&"))
    rect = tuple(float(v) for v in params["viewrect"].split(",")) if "viewrect" in params else None
    return int(params["page"]), rect


def inside_fraction(box: tuple, rect: tuple) -> float:
    _, x, y, w, h = box
    rx, ry, rw, rh = rect
    ix = max(0.0, min(x + w, rx + rw) - max(x, rx))
    iy = max(0.0, min(y + h, ry + rh) - max(y, ry))
    return (ix * iy) / (w * h) if w * h > 0 else 0.0


def search_v1(quote: list[str], sentences: list[dict]) -> tuple[float, list[tuple]]:
    """Frozen v1: windows of 1 to 4 whole consecutive sentences."""
    best, boxes = 0.0, []
    for i in range(len(sentences)):
        for n in range(1, 5):
            window = sentences[i:i + n]
            ratio = SequenceMatcher(None, quote, [t for s in window for t in s["tokens"]], autojunk=False).ratio()
            if ratio > best:
                best, boxes = ratio, [b for s in window for b in s["boxes"]]
    return best, boxes


def search_v2(quote: list[str], sentences: list[dict]) -> tuple[float, list[tuple]]:
    """Amended v2: token windows of the quote's length, +/-20%, over the whole stream."""
    stream, owner = [], []
    for index, s in enumerate(sentences):
        stream += s["tokens"]
        owner += [index] * len(s["tokens"])
    best, boxes = 0.0, []
    n = len(quote)
    first = set(quote[:3])
    for size in sorted({max(1, round(n * f)) for f in (0.8, 0.9, 1.0, 1.1, 1.2)}):
        for start in range(0, len(stream) - size + 1):
            if stream[start] not in first:
                continue
            ratio = SequenceMatcher(None, quote, stream[start:start + size], autojunk=False).ratio()
            if ratio > best:
                best = ratio
                boxes = [b for i in sorted(set(owner[start:start + size])) for b in sentences[i]["boxes"]]
    return best, boxes


def classify(best: float, boxes: list[tuple], rects: list[tuple], rule: str) -> str:
    if best < THRESHOLD:
        return "nowhere"
    if rule == "v1":
        on_page = [(b, r) for b in boxes for (p, r) in rects if b[0] == p]
        area = sum(b[3] * b[4] for b in boxes)
        covered = sum(b[3] * b[4] * inside_fraction(b, r) for b, r in on_page)
        return "in-region" if area and covered / area >= 0.5 else "elsewhere"
    hit = any(b[0] == p and inside_fraction(b, r) >= 0.5 for b in boxes for (p, r) in rects)
    return "in-region" if hit else "elsewhere"


def pdftotext_pages(pdf: Path, pages: list[int]) -> str:
    text = ""
    for page in pages:
        text += subprocess.run(["pdftotext", "-f", str(page), "-l", str(page), str(pdf), "-"],
                               capture_output=True, text=True, check=True).stdout
    return " ".join(text.split())


def main() -> None:
    cases = json.loads((ROOT / "cases" / "cases.json").read_text())
    by_hash = {sha256(path): name for name, path in ASSETS.items()}
    only_asset = sys.argv[1] if len(sys.argv) > 1 else None
    sentences = load_sentences()
    observations = []
    for case in cases["cases"]:
        for link in case["links"]:
            locator = link["locator"]
            if not locator:
                continue
            asset = by_hash.get(locator["assetId"])
            if only_asset and asset != only_asset:
                continue
            fragments = [parse_fragment(s["value"]) for s in locator["selectors"] if s["type"] == "FragmentSelector"]
            quote = next((s["exact"] for s in locator["selectors"] if s["type"] == "TextQuoteSelector"), None)
            structure = asset is not None and all(
                1 <= page <= PAGES and (rect is None or (rect[0] >= 0 and rect[1] >= 0
                                                         and rect[0] + rect[2] <= PAGE_W and rect[1] + rect[3] <= PAGE_H))
                for page, rect in fragments)
            rects = [(page, rect if rect else (0, 0, PAGE_W, PAGE_H)) for page, rect in fragments]
            row = {"case": case["id"], "link": link["id"], "asset": asset, "assetId": locator["assetId"],
                   "structureResolves": structure, "assetAvailable": asset is not None, "attempted": True}
            if quote is None:
                row["quote"] = {"v1": "absent", "v2": "absent"}
            else:
                q = tokens(quote)
                b1, boxes1 = search_v1(q, sentences)
                b2, boxes2 = search_v2(q, sentences)
                row["quote"] = {"v1": classify(b1, boxes1, rects, "v1"), "v2": classify(b2, boxes2, rects, "v2")}
                row["similarity"] = {"v1": round(b1, 3), "v2": round(b2, 3)}
                row["matchPages"] = {"v1": sorted({b[0] for b in boxes1}), "v2": sorted({b[0] for b in boxes2})}
                page_text = pdftotext_pages(ASSETS[asset], [p for p, _ in fragments])
                row["baselineVerbatimGate"] = "pass" if " ".join(quote.split()) in page_text else "fail"
            observations.append(row)
    out = ROOT / "results" / (f"locator-observations-{only_asset}.json" if only_asset else "locator-observations.json")
    out.write_text(json.dumps(observations, indent=2) + "\n")
    print(json.dumps([(o["case"], o["link"], o["quote"], o.get("similarity"), o.get("baselineVerbatimGate")) for o in observations]))


if __name__ == "__main__":
    main()
