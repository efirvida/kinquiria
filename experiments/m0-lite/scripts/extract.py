#!/usr/bin/env python3
"""Run the M0-lite extractions on the paper and record exactly what ran.

Inputs:  experiments/m0-lite/private/paper.pdf
Outputs: private/grobid.tei.xml, private/pdftotext-<mode>.txt   (copyrighted, gitignored)
         extraction/grobid-run.json, extraction/pdftotext-run.json (hashes, commands, versions)

Requires podman, curl and pdftotext. Uses only the Python standard library.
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
PRIVATE = ROOT / "private"
RECORDS = ROOT / "extraction"
PAPER = PRIVATE / "paper.pdf"

GROBID_IMAGE = "docker.io/grobid/grobid:0.9.1-crf"
GROBID_DIGEST = "sha256:eb306e6d494f6f7e89b35bbaf3b4925afd58c6a5638c775f2a1c35bfd3c5db0d"
GROBID_PORT = 8070
CONTAINER = "m0-lite-grobid"
# Elements whose PDF coordinates GROBID adds to the TEI: sentences, paragraphs,
# headings, figures/tables and formulas.
TEI_COORDINATES = ["s", "p", "head", "figure", "formula"]
PDFTOTEXT_MODES = {"default": [], "layout": ["-layout"], "raw": ["-raw"]}


def sha256(path: Path) -> str:
    return "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest()


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def run(cmd: list[str], **kwargs) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, text=True, **kwargs)


def wait_for_grobid(timeout_s: int = 180) -> None:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(f"http://localhost:{GROBID_PORT}/api/isalive", timeout=5) as r:
                if r.read().strip() == b"true":
                    return
        except OSError:
            pass
        time.sleep(2)
    raise TimeoutError(f"GROBID did not become alive within {timeout_s}s")


def grobid_version() -> str:
    with urllib.request.urlopen(f"http://localhost:{GROBID_PORT}/api/version", timeout=5) as r:
        return r.read().decode().strip()


def start_grobid() -> None:
    run(["podman", "rm", "-f", CONTAINER])
    started = run([
        "podman", "run", "-d", "--rm", "--name", CONTAINER,
        "-p", f"127.0.0.1:{GROBID_PORT}:8070", f"docker.io/grobid/grobid@{GROBID_DIGEST}",
    ])
    if started.returncode != 0:
        sys.exit(f"podman run failed: {started.stderr.strip()}")
    wait_for_grobid()


def extract_grobid(paper_hash: str) -> dict:
    out = PRIVATE / "grobid.tei.xml"
    cmd = ["curl", "-sS", "--fail", "-o", str(out), "-F", f"input=@{PAPER}", "-F", "segmentSentences=1"]
    for element in TEI_COORDINATES:
        cmd += ["-F", f"teiCoordinates={element}"]
    cmd.append(f"http://localhost:{GROBID_PORT}/api/processFulltextDocument")
    began = time.monotonic()
    result = run(cmd)
    return {
        "tool": "grobid",
        "version": grobid_version(),
        "image": GROBID_IMAGE,
        "imageDigest": GROBID_DIGEST,
        "endpoint": "/api/processFulltextDocument",
        "params": {"segmentSentences": 1, "teiCoordinates": TEI_COORDINATES},
        "input": {"path": "private/paper.pdf", "hash": paper_hash},
        "output": {"path": "private/grobid.tei.xml", "hash": sha256(out) if out.exists() else None},
        "exitCode": result.returncode,
        "stderr": result.stderr.strip(),
        "wallSeconds": round(time.monotonic() - began, 2),
        "ranAt": now(),
    }


def extract_pdftotext(paper_hash: str) -> dict:
    version = run(["pdftotext", "-v"]).stderr.strip().splitlines()[0]
    outputs = []
    for mode, flags in PDFTOTEXT_MODES.items():
        out = PRIVATE / f"pdftotext-{mode}.txt"
        result = run(["pdftotext", *flags, str(PAPER), str(out)])
        outputs.append({
            "mode": mode,
            "flags": flags,
            "path": f"private/{out.name}",
            "hash": sha256(out) if out.exists() else None,
            "exitCode": result.returncode,
        })
    return {"tool": "pdftotext", "version": version, "input": {"hash": paper_hash}, "outputs": outputs, "ranAt": now()}


def main() -> None:
    if not PAPER.exists():
        sys.exit(f"missing {PAPER}: copy the paper there first")
    RECORDS.mkdir(exist_ok=True)
    paper_hash = sha256(PAPER)

    pdftotext_record = extract_pdftotext(paper_hash)
    (RECORDS / "pdftotext-run.json").write_text(json.dumps(pdftotext_record, indent=2) + "\n")

    start_grobid()
    try:
        grobid_record = extract_grobid(paper_hash)
    finally:
        run(["podman", "stop", CONTAINER])
    (RECORDS / "grobid-run.json").write_text(json.dumps(grobid_record, indent=2) + "\n")

    print(json.dumps({"paper": paper_hash, "grobidExit": grobid_record["exitCode"],
                      "grobidSeconds": grobid_record["wallSeconds"]}))
    if grobid_record["exitCode"] != 0:
        sys.exit(1)


if __name__ == "__main__":
    main()
