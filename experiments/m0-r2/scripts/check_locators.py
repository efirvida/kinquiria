#!/usr/bin/env python3
"""Round-2 locator-validity observations for one paper.

For every PDF locator in cases/<slug>.cases.json, observe structure (page range,
rectangles inside the page, against pdfinfo page sizes), quote presence
(in-region | elsewhere | nowhere | absent, against GROBID sentence coordinates,
procedure locator-validity.adr-0006 v2 only) and the verbatim-gate baseline.

Writes results/<slug>-observations.json. Outcomes are decided by packages/core
decideLocatorValidity in scripts/decide.mjs, not here.

Usage:  check_locators.py <slug>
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
THRESHOLD = 0.85


def tokens(text: str) -> list[str]:
    text = unicodedata.normalize("NFKC", text)
    text = re.sub(r"(\w)-\s+(\w)", r"\1\2", text)
    return re.findall(r"[a-z0-9]+", text.lower())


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


def page_crop_offsets(pdf: Path) -> dict[int, tuple[float, float]]:
    """GROBID boxes are CropBox-relative, poppler -bbox words MediaBox-relative.

    Returns per page the (dx, dy) that maps a GROBID box into poppler's space:
    dx = CropBox.x0, dy = MediaBox.height - CropBox.y1. Pages without a crop
    offset (round-1 Jeon) map to (0, 0), preserving round-1 behaviour.
    """
    out = subprocess.run(["pdfinfo", "-box", "-f", "1", "-l", "9999", str(pdf)],
                         capture_output=True, text=True, check=True).stdout
    media, crop, offsets = {}, {}, {}
    for line in out.splitlines():
        m = re.match(r"Page\s+(\d+)\s+(MediaBox|CropBox):\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)", line)
        if m:
            page, kind = int(m.group(1)), m.group(2)
            box = tuple(float(m.group(i)) for i in (3, 4, 5, 6))
            (media if kind == "MediaBox" else crop)[page] = box
    for page, (x0, _, _, y1) in crop.items():
        if page in media:
            offsets[page] = (x0, media[page][3] - y1)
    return offsets


def load_sentences(tei: Path, offsets: dict[int, tuple[float, float]]) -> list[dict]:
    root = ET.parse(tei).getroot()
    sentences = []
    for s in root.findall(".//t:s", NS):
        boxes = []
        for part in s.get("coords").split(";"):
            page, x, y, w, h = part.split(",")
            dx, dy = offsets.get(int(page), (0.0, 0.0))
            boxes.append((int(page), float(x) + dx, float(y) + dy, float(w), float(h)))
        sentences.append({"tokens": tokens("".join(s.itertext())), "boxes": boxes})
    return sentences


def parse_fragment(value: str):
    params = dict(part.split("=", 1) for part in value.split("&"))
    rect = tuple(float(v) for v in params["viewrect"].split(",")) if "viewrect" in params else None
    return int(params["page"]), rect


def inside_fraction(box: tuple, rect: tuple) -> float:
    _, x, y, w, h = box
    rx, ry, rw, rh = rect
    ix = max(0.0, min(x + w, rx + rw) - max(x, rx))
    iy = max(0.0, min(y + h, ry + rh) - max(y, ry))
    return (ix * iy) / (w * h) if w * h > 0 else 0.0


def search_v2(quote: list[str], sentences: list[dict]):
    """Token windows of the quote's length, +/-20%, over the whole stream (frozen v2)."""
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


def classify(best: float, boxes: list[tuple], rects: list[tuple]) -> str:
    if best < THRESHOLD:
        return "nowhere"
    hit = any(b[0] == p and inside_fraction(b, r) >= 0.5 for b in boxes for (p, r) in rects)
    return "in-region" if hit else "elsewhere"


def pdftotext_pages(pdf: Path, pages: list[int]) -> str:
    text = ""
    for page in pages:
        text += subprocess.run(["pdftotext", "-f", str(page), "-l", str(page), str(pdf), "-"],
                               capture_output=True, text=True, check=True).stdout
    return " ".join(text.split())


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit("usage: check_locators.py <slug>")
    slug = sys.argv[1]
    pdf = ROOT / "private" / f"{slug}-paper.pdf"
    tei = ROOT / "private" / f"{slug}.tei.xml"
    asset_hash = sha256(pdf)
    sizes = page_sizes(pdf)
    offsets = page_crop_offsets(pdf)
    sentences = load_sentences(tei, offsets)
    cases = json.loads((ROOT / "cases" / f"{slug}.cases.json").read_text())
    observations = []
    for case in cases["cases"]:
        for link in case["links"]:
            locator = link["locator"]
            fragments = [parse_fragment(s["value"]) for s in locator["selectors"]
                         if s["type"] == "FragmentSelector" and s["conformsTo"].endswith("rfc3778")]
            quote = next((s["exact"] for s in locator["selectors"] if s["type"] == "TextQuoteSelector"), None)
            structure = all(
                1 <= page <= len(sizes) and (rect is None or (
                    rect[0] >= 0 and rect[1] >= 0
                    and rect[0] + rect[2] <= sizes.get(page, (0, 0))[0]
                    and rect[1] + rect[3] <= sizes.get(page, (0, 0))[1]))
                for page, rect in fragments)
            rects = [(page, rect if rect else (0, 0, *sizes.get(page, (595.276, 793.701))))
                     for page, rect in fragments]
            row = {"case": case["id"], "link": link["id"], "asset": "v1", "assetId": locator["assetId"],
                   "structureResolves": structure, "assetAvailable": locator["assetId"] == asset_hash,
                   "attempted": True}
            if quote is None:
                row["quote"] = {"v2": "absent"}
            else:
                q = tokens(quote)
                b2, boxes2 = search_v2(q, sentences)
                row["quote"] = {"v2": classify(b2, boxes2, rects)}
                row["similarity"] = {"v2": round(b2, 3)}
                row["matchPages"] = {"v2": sorted({b[0] for b in boxes2})}
                row["baselineVerbatimGate"] = "pass" if " ".join(quote.split()) in pdftotext_pages(pdf, [p for p, _ in fragments]) else "fail"
            observations.append(row)
    out = ROOT / "results" / f"{slug}-observations.json"
    out.write_text(json.dumps(observations, indent=2) + "\n")
    print(json.dumps([(o["case"], o["link"], o["quote"], o.get("similarity"), o.get("baselineVerbatimGate")) for o in observations]))


if __name__ == "__main__":
    main()
