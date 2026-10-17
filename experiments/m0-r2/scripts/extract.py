#!/usr/bin/env python3
"""Round-2 extraction for one paper: GROBID TEI with coordinates + pdftotext baselines.

Usage:  extract.py <slug>   (slug from papers.json; PDF at private/<slug>-paper.pdf)

Outputs (gitignored where copyrighted):
  private/<slug>.tei.xml, private/<slug>-pdftotext-<mode>.txt
  extraction/<slug>-grobid-run.json, extraction/<slug>-pdftotext-run.json

Reuses an already-running GROBID container if healthy (shared setup is not
charged to the article's budget); otherwise starts the pinned image. Uses only
the Python standard library.
"""

import hashlib
import json
import subprocess
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GROBID_IMAGE = "docker.io/grobid/grobid:0.9.1-crf"
GROBID_DIGEST = "sha256:eb306e6d494f6f7e89b35bbaf3b4925afd58c6a5638c775f2a1c35bfd3c5db0d"
GROBID_PORT = 8070
CONTAINER = "m0-lite-grobid"
TEI_COORDINATES = ["s", "p", "head", "figure", "formula"]
PDFTOTEXT_MODES = {"default": [], "layout": ["-layout"], "raw": ["-raw"]}


def sha256(path: Path) -> str:
    return "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest()


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def run(cmd: list[str], **kwargs) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, text=True, **kwargs)


def grobid_healthy() -> bool:
    try:
        with urllib.request.urlopen(f"http://localhost:{GROBID_PORT}/api/version", timeout=5) as r:
            print("grobid version:", r.read().decode().strip())
        return True
    except Exception:
        return False


def wait_for_grobid(timeout_s: int = 180) -> None:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        if grobid_healthy():
            return
        time.sleep(2)
    sys.exit("GROBID did not become healthy in time")


def start_grobid() -> None:
    run(["podman", "rm", "-f", CONTAINER])
    started = run([
        "podman", "run", "-d", "--rm", "--name", CONTAINER,
        "-p", f"127.0.0.1:{GROBID_PORT}:8070", f"docker.io/grobid/grobid@{GROBID_DIGEST}",
    ])
    if started.returncode != 0:
        sys.exit(f"podman run failed: {started.stderr.strip()}")
    wait_for_grobid()


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit("usage: extract.py <slug>")
    slug = sys.argv[1]
    private = ROOT / "private"
    records = ROOT / "extraction"
    records.mkdir(exist_ok=True)
    paper = private / f"{slug}-paper.pdf"
    if not paper.exists():
        sys.exit(f"missing {paper}")
    paper_hash = sha256(paper)

    if not grobid_healthy():
        start_grobid()

    t0 = time.monotonic()
    tei = private / f"{slug}.tei.xml"
    cmd = ["curl", "-sS", "--fail", "-o", str(tei), "-F", f"input=@{paper}", "-F", "segmentSentences=1"]
    for element in TEI_COORDINATES:
        cmd += ["-F", f"teiCoordinates={element}"]
    cmd += [f"http://localhost:{GROBID_PORT}/api/processFulltextDocument"]
    result = run(cmd, timeout=300)
    grobid_seconds = round(time.monotonic() - t0, 1)
    if result.returncode != 0:
        sys.exit(f"GROBID call failed: {result.stderr.strip()}")

    sentences = 0
    coords_ok = True
    if tei.exists():
        import xml.etree.ElementTree as ET
        ns = {"t": "http://www.tei-c.org/ns/1.0"}
        root = ET.parse(tei).getroot()
        s_elems = root.findall(".//t:s", ns)
        sentences = len(s_elems)
        coords_ok = all(s.get("coords") for s in s_elems)

    grobid_record = {
        "slug": slug, "recordedAt": now(), "tool": "GROBID 0.9.1-crf via podman",
        "image": GROBID_IMAGE, "digest": GROBID_DIGEST,
        "input": {"path": f"private/{slug}-paper.pdf", "hash": paper_hash},
        "output": {"path": f"private/{slug}.tei.xml", "hash": sha256(tei) if tei.exists() else None},
        "sentences": sentences, "allSentencesHaveCoordinates": coords_ok,
        "wallSeconds": grobid_seconds,
        "command": "curl .../api/processFulltextDocument segmentSentences=1 teiCoordinates=" + ",".join(TEI_COORDINATES),
    }
    (records / f"{slug}-grobid-run.json").write_text(json.dumps(grobid_record, indent=2) + "\n")

    pt_records = []
    for mode, extra in PDFTOTEXT_MODES.items():
        t1 = time.monotonic()
        out = private / f"{slug}-pdftotext-{mode}.txt"
        r = run(["pdftotext", *extra, str(paper), str(out)], timeout=60)
        if r.returncode != 0:
            sys.exit(f"pdftotext {mode} failed: {r.stderr.strip()}")
        pt_records.append({
            "slug": slug, "mode": mode, "command": f"pdftotext {' '.join(extra)}".strip(),
            "output": {"path": f"private/{slug}-pdftotext-{mode}.txt", "hash": sha256(out)},
            "wallSeconds": round(time.monotonic() - t1, 2),
        })
    version = run(["pdftotext", "-v"]).stderr.strip().splitlines()[0]
    (records / f"{slug}-pdftotext-run.json").write_text(
        json.dumps({"slug": slug, "recordedAt": now(), "tool": version, "runs": pt_records}, indent=2) + "\n")
    print(json.dumps({"slug": slug, "sentences": sentences, "coords_ok": coords_ok,
                      "grobidSeconds": grobid_seconds}))


if __name__ == "__main__":
    main()
