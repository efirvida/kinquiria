#!/usr/bin/env python3
"""From cases/cases.json, write the blank references.json template and the
human-readable cases/README.md the researcher reads to fill it.

Refuses to overwrite a references.json that already holds judgments.
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CASES = ROOT / "cases" / "cases.json"
REFS = ROOT / "references.json"
SHEET = ROOT / "cases" / "README.md"


def template(cases: dict) -> dict:
    refs = {
        "about": "Human reference judgments. Fill every 'expected' with pass | fail | inconclusive | not_run and give a reason, BEFORE any check output exists. Commit this file to freeze it; later changes must keep the original and state why.",
        "frozenBy": None,
        "frozenAt": None,
        "timeBudgetMinutes": {"value": None, "meaning": "Researcher minutes you would accept for auditing a paper of this size with this method."},
        "judgments": [],
    }
    for case in cases["cases"]:
        for link in case["links"]:
            dims = ["locator-validity"] if link["locator"] else []
            dims.append("semantic-support")
            if case["id"] == "X3" and link["id"] == "E-006":
                dims += ["execution-reproduction", "methodological-assessment"]
            for dim in dims:
                judgment = {"case": case["id"], "claim": case["claim"]["id"], "link": link["id"],
                            "relation": link["relation"], "dimension": dim, "expected": None, "reason": ""}
                if case["id"] == "X4" and dim == "locator-validity":
                    judgment["note"] = "Asset revision v2. Give the expected outcome for v2 before re-running, and after re-running, as two judgments."
                    refs["judgments"].append(judgment | {"phase": "before-rerun"})
                    refs["judgments"].append(judgment | {"phase": "after-rerun"})
                    continue
                refs["judgments"].append(judgment)
    return refs


def sheet(cases: dict) -> str:
    lines = ["# M0-lite cases (generated from cases.json)", "",
             "Read this to fill `../references.json`. Page numbers are PDF pages (1-14), not journal pages (91-104). "
             "*Constructed* cases were built by the author on purpose; they are not defects of the paper.", ""]
    for case in cases["cases"]:
        kind = "constructed" if case["constructed"] else "real"
        lines += [f"## {case['id']} — {kind}", "", f"**Claim {case['claim']['id']}:** {case['claim']['text']}", ""]
        for link in case["links"]:
            if not link["locator"]:
                lines += [f"- **{link['id']}** ({link['relation']}) → `{link['target']}`. "
                          f"*Expressiveness gap:* {link['expressivenessGap']}", ""]
                continue
            selectors = link["locator"]["selectors"]
            fragments = ", ".join(s["value"] for s in selectors if s["type"] == "FragmentSelector")
            quote = next((s["exact"] for s in selectors if s["type"] == "TextQuoteSelector"), None)
            asset = "v2" if link["locator"]["assetId"] != cases["assets"]["v1"] else "v1"
            lines.append(f"- **{link['id']}** ({link['relation']}, asset {asset}) at `{fragments}`")
            if quote:
                lines.append(f"  > {quote}")
            if "constructedError" in link:
                lines.append(f"  - constructed error: {link['constructedError']}")
            lines.append("")
    return "\n".join(lines)


def main() -> None:
    cases = json.loads(CASES.read_text())
    if REFS.exists() and any(j["expected"] for j in json.loads(REFS.read_text())["judgments"]):
        sys.exit("references.json already holds judgments; not overwriting")
    REFS.write_text(json.dumps(template(cases), indent=2, ensure_ascii=False) + "\n")
    SHEET.write_text(sheet(cases))


if __name__ == "__main__":
    main()
