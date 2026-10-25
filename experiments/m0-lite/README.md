# M0-lite materials

Execution materials for the [M0-lite protocol](../../odd/tasks/srh-m0-spike.md). Nothing here is a ledger implementation; it is the minimum needed to run and retain the experiment.

| Path | Content | In git |
| --- | --- | --- |
| `scripts/` | Extraction and check scripts, exactly as executed | yes |
| `asset.json` | Paper identity: citation, SHA-256 of the PDF bytes, size, retrieval instructions | yes |
| `extraction/` | Run records: tool, image digest, command, exit code, output hashes | yes |
| `cases/` | Drafted claims, evidence links and locators (short quotes only) | yes |
| `references.json` | Human reference judgments, frozen by commit before any check output | yes |
| `results/` | Check records and the comparison against references | yes |
| `time-log.md` | Minutes per activity and what hurt | yes |
| `private/` | The PDF and full-text derivatives (TEI, `pdftotext` output) | **no**, publisher copyright |

Anyone with the same PDF bytes (same SHA-256) can regenerate `private/` from the scripts and the pinned image.
