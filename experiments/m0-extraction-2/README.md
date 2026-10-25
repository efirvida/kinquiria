# M0 live case 2 — captured and development judgments complete

**The authorized live invocation retained 14 draft claims/checks; both existing judges assessed all 14 claims.** Each labeled 14/14 `supported`, 0 `refuted`, 0 `inconclusive`: 28/28 outputs, agreement 14/14, disagreement 0/14, no missing items. [Semantic results](review/semantic-results.json) links the exact packet, mapping and retained responses by SHA-256. This completes T3/S3/S6 development evidence, not production acceptance or scientific validation. T5 bounded closeout is complete with local commits `81541dc` (runtime), `92719f9` (original case/EOF runner) and `bdfe87b` (successor case/blind evidence); `9d6fd4d` records the final task-document closeout. Review these three dependent unit boundaries, not the accumulated branch diff; their substantial workload exceeds the initial forecast. No publishing or whole-M0 production-readiness claim is made.

[result.json](result.json) is an immutable **capture-time snapshot**, byte-identical to `tmp/summary.json`. Its historical `semanticSupport: not_run` and pending status describe capture time, before the separate judgments. They are deliberately not rewritten; current semantic evidence lives in [review/semantic-results.json](review/semantic-results.json).

## Blind assessment and limitations

| Judge | Retained task ID | Coverage and labels |
| --- | --- | --- |
| [jd-judge-a](review/responses-jd-judge-a.json) | `mvei5bdl-8-76r8` | 14/14 IDs exactly once; all supported |
| [jd-judge-b](review/responses-jd-judge-b.json) | `mvei5bdm-9-c1pp` | 14/14 IDs exactly once; all supported |

Both report packet-only exposure: full native page 1, paper identification and claim text, no other evidence read. The same [blind packet](review/blind-packet.json) was supplied to both. It excludes locators, checks, mechanical outcomes, expectations, extraction process, retries and accuracy targets. None of the claims has a scope field. [mapping.private.json](review/mapping.private.json) is orchestrator-only audit mapping, not a claim of secret storage; it was not judge input. Exact rationales and exposure declarations remain in the response files, not reconstructed here.

**Runtime-model independence is unproven; rationales are similar.** Separate judge identities and agreement on the same packet do not establish independent scientific validation, human truth, external verification, production reliability or equal-quality manual/system utility. Prior exposure beyond their declarations is not independently verified. Human-reference evaluation remains deferred until production readiness. No favorable subset was selected and no additional inference was performed for closeout.

## Retained execution and mechanical evidence

| Item | Observed evidence / boundary |
| --- | --- |
| Attempt | One CLI invocation, zero runner retries, exit 0; no rerun during evidence closeout |
| Stored candidates | 14 claims and 14 checks; stored result matches tool result |
| Admission | Capture reports admitted entities/events/counters unchanged; no promotion or ledger/check changes during closeout |
| Model | Frozen `openai/gpt-6.1-sol`; captured nested provenance matches frozen context |
| Mechanical checks | 8 pass, 0 fail, 6 inconclusive, 0 not_run; distinct from semantic judgments and withheld from judges |
| Retry limitation | No observed agent/summarization retries; provider transport retries not reliably observable or controlled |
| Raw evidence | Ignored `tmp/` retains sessions/captures/drafts privately; no raw logs/provider output read for this closeout |
| Predecessor | Consumed [m0-live-1](../m0-extraction/README.md) timed out without output; original captures remain unchanged |

### Why six locator checks are inconclusive

Stored `locatorCheck.reason` is identical for drafts `m0-live-2-9` through `m0-live-2-14`: “the address resolves but the extractor found the quote nowhere; extractor blindness is not evidence of absence”. Their limitations are “page-text comparison only; semantic support not assessed” and “quote absence is bounded by Poppler text extraction”. This records a mechanical quote-match limitation, not demonstrated falsity or an established root cause of the mismatch. No raw logs, PDF reread, model retry, restaging or promotion was used to investigate it. Both judges' semantic support does not upgrade these six mechanical checks; ADR-0006 remains unchanged.

## Frozen source and packet integrity

The source remains `wes-4-369-2019.pdf`, page 1, *A vortex-based tip/smearing correction for the actuator line*. During earlier packet preparation, a single authorized native reread used existing `readPdf`/Poppler and matched:

- PDF asset: `sha256:3ed20dd2d466640b26fef219fbb96c40d8e04c048d4404b86d5188175a9b46a4`.
- Full native selected text: `sha256:717dd6d4669dbc7ed86efd00c841e388bb0a8b4750d3531547b5d9fd6e0835a8`, 4,764 bytes.
- Retained packet bytes: `sha256:84be293e2f5d323c620164540b5825e3d005cd544f636fbbc18db97cc53c1ae3`.

Preparation retained a text fingerprint, not a separate text file. The packet retains the exact full selected text without normalization. All 14 returned claims appear once, shuffled with random UUIDs; the private mapping preserves auditability without exposing draft order or IDs to judges. No original capture or frozen protocol was modified.

## Deterministic evidence verification (no inference)

```sh
node experiments/m0-extraction-2/review/verify.mjs
```

Checks the complete draft/packet/mapping bijection, exact text/scope, neutral IDs, field allowlist, frozen page hash/bytes, byte-identical summary, both judges' IDs/labels/rationales/exposure/task IDs, semantic artifact hashes/per-item mapping/aggregates, six mechanical reasons and current docs/task status. Reads only retained protocol, packet/mapping, drafts, responses, summaries and current docs. It does not rerun extraction, model, preparation, runner, ledger indexing or judges. Do not run the old readiness test: its absent-attempt precondition is intentionally no longer true.

Earlier EOF regression and preparation readiness checks are historical deterministic evidence, not semantic evaluation. Frozen baseline, attempt marker, provider/model, budgets and isolated ledger remain unchanged. Do not rerun the consumed case, restage, switch provider/model, or infer new attempt authorization. Parent owns local commits; no publishing or issue closure is claimed.

## Key Learnings

- Closing stdin releases headless one-shot startup; stored tool results, not exit code alone, establish execution.
- A frozen text hash is not retained text; exact hash-verified local recovery restored review input without another model attempt.
- Mechanical quote matching and semantic support answer different questions: six quote-nowhere checks remain inconclusive despite supported judgments.
- Complete neutral-ID coverage preserves the denominator; same-packet agreement and similar rationales require explicit independence limits.
- Immutable capture-time status and later semantic evidence belong in separate linked artifacts. Development evidence is complete here; human references remain deferred until production readiness, and ARCHITECTURE §21.2 schedules the full-cost utility comparison after M1. Neither is established by this case.
