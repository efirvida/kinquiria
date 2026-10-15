#!/usr/bin/env python3
"""Longest contiguous run of a sentence's words inside one page of pdftotext output.

Reproduces the reverted spike's measurement with retained materials: if a
sentence of N words survives only as short fragments, a verbatim-quote gate
over that text cannot see it.
"""

import json
import re
import subprocess
import unicodedata
import sys
import xml.etree.ElementTree as ET
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAPER = ROOT / "private" / "paper.pdf"
TEI = ROOT / "private" / "grobid.tei.xml"
NS = {"t": "http://www.tei-c.org/ns/1.0"}
MODES = {"default": (), "layout": ("-layout",), "raw": ("-raw",)}


def tokens(text: str, normalize: bool = True) -> list[str]:
    """Lower-cased word tokens. With normalize, undo ligatures (NFKC) and
    end-of-line hyphenation first; without it, compare raw text, as a naive
    verbatim gate would."""
    if normalize:
        text = unicodedata.normalize("NFKC", text)
        text = re.sub(r"(\w)-\s+(\w)", r"\1\2", text)
    return re.findall(r"[a-z0-9]+", text.lower())


def longest_run(needle: list[str], haystack: list[str]) -> int:
    best = 0
    previous = [0] * (len(haystack) + 1)
    for word in needle:
        current = [0] * (len(haystack) + 1)
        for j, other in enumerate(haystack, start=1):
            if word == other:
                current[j] = previous[j - 1] + 1
                best = max(best, current[j])
        previous = current
    return best


@lru_cache(maxsize=None)
def page_text(page: int, flags: tuple[str, ...]) -> str:
    out = subprocess.run(["pdftotext", *flags, "-f", str(page), "-l", str(page), str(PAPER), "-"],
                         capture_output=True, text=True, check=True)
    return out.stdout


def main() -> None:
    wanted = {int(arg) for arg in sys.argv[1:]}
    sentences = ET.parse(TEI).getroot().findall(".//t:s", NS)
    rows = []
    for index, sentence in enumerate(sentences):
        if wanted and index not in wanted:
            continue
        page = int(sentence.get("coords").split(",")[0])
        words = tokens("".join(sentence.itertext()))
        row = {"sentence": index, "page": page, "words": len(words)}
        raw_words = tokens("".join(sentence.itertext()), normalize=False)
        for mode, flags in MODES.items():
            text = page_text(page, flags)
            row[mode] = longest_run(words, tokens(text))
            row[f"{mode}Unnormalized"] = longest_run(raw_words, tokens(text, normalize=False))
        rows.append(row)
    print(json.dumps(rows))


if __name__ == "__main__":
    main()
