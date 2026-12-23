---
description: Blind verifier panel on one pinned claim revision, then judge and confirmed checks
argument-hint: "<claim-id> <revision> <research-dir>"
---
Audit claim $1 at exact revision $2 in research directory $3.
Query its full text, scope, question, evidence links and input revisions. Clarify missing paths, policy, permissions and review profile. Use review_panel with verifier, a self-contained brief and this one subject revision, and the reviewers the person chose in Settings (where no settings exist, name 2–5 models of different families). Never include the author's rationale, earlier judgements or parent transcript.
The tool saves each blind reviewer report and then invokes judge. Read its comparison map without inferring a verdict from agreement. Preserve disagreement and possible correlated error. Convert each reviewer's dimension/revision judgement into its own CheckRecord, with distinct id, pinned inputs, procedure/version, performedBy model and exposure blind, reason, limitations, and the retained review file as evidence. Do not combine reviews into a single check or invent tests that were not run.
Use ledger_record_checks for the whole batch; it requires one confirmation from the person. If the person declines or no UI exists, record nothing and report that fact.
