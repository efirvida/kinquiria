# UniMERNet tiny preparation — offline imports verified, no inference

## Current result and authorization

**T3a, S3–S5 only.** S5/L13 records the owner's “si”: accept the historical
redirect-accounting limitation and allow a **separate additional 2 GiB** of metered
downloads, keeping the **6 GiB total setup disk** limit and prohibiting inference.
This is not a retroactive proof or reset of the original acquisition ledger.

The official tiny checkpoint and all tokenizer/config assets are now present.
An **82-package, hash-pinned CPU dependency environment** was resolved and installed
offline. After preserved exit139 and GELU-guard failures, the owner explicitly said
“asi” to the **S5/L15** narrow guard adjustment and one final official-path smoke.
That smoke **passed all14 requested imports**, and offline pip check passed.
Current status is **prepared_imports_only**: bounded offline setup self-verification,
not independent approval, weight compatibility or inference correctness.
No package replacement or additional download occurred during either guard correction.

No checkpoint was deserialized, no neural model constructed, and no inference,
formula attempt, crop read, rendering or comparison was performed. Existing extraction
code, reference, protocol, case results and tracker were not edited. No global Python,
dependencies, configuration or caches were changed. The configured verifier remained unavailable, but a fresh independent agent audited the setup without mutations (see the audit section below).

## S5/L15 narrow guard refinement — final observed pass

Before execution, inspected official `unimernet`/model/processors/tasks initialization,
`UniMERModel` and `Blip2Base`, Qformer's import of `transformers.activations`, the
encoder/decoder factories and the complete pinned Transformers activations module.
The latter creates eight parameter-free activation singleton instances at module scope.
Model/tokenizer/checkpoint operations reside inside methods and were not invoked.
The official `ModelZoo()` creates only registry metadata, not a neural model.

The minimal exception allows **exact class identities**, not all `nn.Module` subclasses:
`transformers.activations.{GELUActivation,NewGELUActivation,FastGELUActivation,
QuickGELUActivation,MishActivation,LinearActivation}` and `torch.nn.SiLU`.
The guard obtains identities from the partially initialized activation module and
retains the original Module initializer only for these classes. Other classes,
including subclasses of an allowed class, remain refused. Eight incidental initializers
were observed: GELU twice and each of the other six once. No activation forward call,
model factory call or model construction was performed by the smoke.

Checkpoint entry points `torch.load`, `torch.serialization.load`, `torch.jit.load`
and `torch.hub.load` remain refused. The smoke also refuses
`PreTrainedModel.from_pretrained`, `AutoModel.from_pretrained/from_config` and,
once their definitions are imported, UniMERNet `load_model`,
`load_model_and_preprocess` and `UniMERModel.from_config`. All other Module
constructors still fail. Network namespace, private `/dev`, project-local environment,
model-directory masking and audit rejection of checkpoint/image/PDF reads remain.
These Python guards are setup precautions, not an adversarial/general inference sandbox;
no comprehensive protection against arbitrary malicious native code is claimed.

Exact commands observed:

```sh
timeout 20s python3 -I -B experiments/m2b/private/unimernet-setup/test_activation_guard.py
timeout 230s python3 -I -B experiments/m2b/private/unimernet-setup/narrow_guard.py
```

- Mock test exit0, stdout empty, stderr1 test OK. It used no ML imports: exact
  activation identities accepted, subclass/arbitrary constructor and mock factory denied.
- The **single** L15 official smoke exit0, stderr empty; stdout contained flushed
  BEFORE/AFTER progress and a JSON result for all14 imports. CPython3.11.17,
  `torch==2.2.2+cpu`, `cuda_build=null` confirmed. No timeout or retry occurred.
- Imports passed: `numpy`, `cv2`, `torch`, `torchvision`, `PIL.Image`, `omegaconf`,
  `transformers`, `unimernet.common.config`, `unimernet.tasks`, `unimernet.processors`,
  `unimernet.models.unimernet.unimernet`, `unimernet.models.unimernet.encoder_decoder`,
  `unimernet.models.unimernet.processor`, `unimernet.processors.formula_processor`.
- Offline pip check ran once: exit0, stdout `No broken requirements found.\n`,
  stderr empty. Prior82-entry freeze remains preserved; no packages changed.
- Structural/hash check passed165 historical+16 phase2 downloads,191 source blobs,
  25,763 installed RECORD hashes; model/config/tokenizer assets unchanged.
- New downloads for L15: **0 bytes**. Separate phase2 ledger remains
  **436,095,767/2,147,483,648 bytes**. Current disk is in `phase2.final_disk`.

Exact argv/stdout/stderr: `$SETUP/evidence/narrow-guard.json`. Previous139 and
GELU failures remain unchanged, and `pre-narrow-guard-manifest.json` snapshots the
previous public state. The L15 smoke allowance is consumed; do not repeat official
imports without further authorization. The read-only check below does not repeat them.

## Historical bounded correction: diagnosis and GELU blocker

The single diagnostic command inspected the original smoke/audit hook, ELF runtime
linkage and clean environment. `readelf` and `ldd` both exited0; runtime dependencies
resolved with no missing libraries. With progress flushing and faulthandler, the
original chain imported NumPy and OpenCV, encountered torch/torchvision errors, then
segfaulted during garbage collection while importing Transformers dependencies.
An isolated `transformers` import **without the audit hook** exited1 with
`RuntimeError: Unable to open /dev/urandom` from `torch._C`. This demonstrates a
runtime-device problem independent of the hook; the exact native corruption mechanism
behind the later GC crash is not independently proven.

The namespace used `--ro-bind / /` but lacked a usable private device mount. Correction:
add `bwrap --dev /dev`, preserve network isolation/model masking, enable faulthandler,
flush progress and stop on the first import error instead of continuing after native
initialization failures. Core dumps are disabled for the diagnostic/final children.
No native-library path override, environment replacement, dependency change or network
acquisition was needed. The audit hook was not identified as recursive or causal.

Exactly one final smoke ran. `/dev/urandom` worked; `numpy`, `cv2`, `torch`,
`torchvision`, `PIL.Image`, `omegaconf` and `transformers` imported successfully.
The first official-path import, `unimernet.common.config`, then followed the official
package initialization through Qformer to `transformers.activations`:
`gelu_python = get_activation("gelu_python")` -> `GELUActivation.__init__` ->
`torch.nn.Module.__init__`. The smoke's broad refusal monkeypatch rejected that
activation singleton with `RuntimeError: model construction/deserialization forbidden
in smoke`. This is a **smoke-guard false positive**, not evidence that model weights
or a UniMERNet model were constructed, and not proof of native dependency incompatibility.
The rest of the official imports were not run. The one final-smoke allowance is
exhausted: no additional guard edit/retest or further import loop was performed.

Exact bounded commands observed:

```sh
timeout 230s python3 -I -B experiments/m2b/private/unimernet-setup/diagnose_import.py
timeout 230s python3 -I -B experiments/m2b/private/unimernet-setup/correct_import.py
```

- Diagnostic transaction exit0 (recorded expected failures): original chain exit139
  with flushed progress and faulthandler GC traceback; isolated no-hook import exit1
  with the `/dev/urandom` error. Each import child had60s timeout; runtime inspection10s.
- Final correction transaction **exit1**: structural/hash check passed; final smoke
  exit1 with seven successful dependency imports and exact GELU guard traceback;
  offline pip check exit0, stdout `No broken requirements found.\n`, stderr empty.
  Final children each had90s timeout. No timeouts or retries occurred.
- New transfer for this correction: **0 bytes**. Phase2 stays436,095,767/2,147,483,648.
- Allocated disk at final correction:2,749,411,328/6,442,450,944 bytes; final manifest
  measurement includes subsequent evidence/docs bookkeeping. No packages were changed.

Evidence is preserved verbatim in `$SETUP/evidence/diagnostic-import.json` and
`correction-import.json`; the original139 evidence remains unchanged in
`verification-phase2.json`, and the pre-correction manifest is snapshotted in
`pre-correction-manifest.json`. The original verification scripts are retained as
history; do not rerun smoke/provision commands under this exhausted allowance.

### Parent read-only structural check (no smoke or manifest mutation)

```sh
timeout 30s python3 -I -B experiments/m2b/private/unimernet-setup/check_phase2.py
```

This reuses the existing structural hash checker, validates evidence lineage and
reports the current import-only readiness state while requiring both previous failures
to remain preserved. It imports only verifier/helper definitions, not ML libraries,
and never calls smoke/provision/main or writes files. Expected within30s; a passing
structural check is not independent approval or an inference/functionality test.

## Local paths and provenance

Everything private is below the already ignored
`experiments/m2b/private/unimernet-setup/` (`$SETUP` below).

| Component | Pinned provenance |
| --- | --- |
| Official source | `opendatalab/UniMERNet`, commit `5a2c80d96b1d2dba447ff18d873e5fb73ba03c35` |
| Source archive SHA256 | `2161f6c239dfcab8d9690553596eb831f01b27d557b02d24c9a2099bcd97fa22` |
| Official tiny model | `wanderkid/unimernet_tiny`, revision `3f09ac4b1cd583be47ea20a7d7daef839473028a` |
| Checkpoint SHA256 | `6f7608624e2d7549c7f0f05fcfbe073ae521328cf70f1d46374d96f9881d7371` |
| Local runtime | Astral `python-build-standalone` release `20261013`, CPython3.11.17 Linux x86_64 GNU stripped install-only |
| Runtime archive SHA256 | `3b8e5a248bcc351265ffe68f5e457668a2e09c99a47f81f658988c7d3d107522`, matched release digest before extraction in phase1 |
| Dependency interpreter | `$SETUP/env-phase2/bin/python`, venv of retained `$SETUP/runtime/python/bin/python3` |
| Exact dependency lock | `$SETUP/requirements-phase2.lock`,82 exact versions with SHA256 |
| Source directory | `$SETUP/upstream/UniMERNet-5a2c80d96b1d2dba447ff18d873e5fb73ba03c35/` |
| Model directory | `$SETUP/models/unimernet_tiny/` |

The official README links this tiny repository; this is **not a community ONNX
conversion**. The model directory contains `.gitattributes`, `README.md`, `config.json`,
`preprocessor_config.json`, `tokenizer.json`, `tokenizer_config.json` and the
430,075,701-byte `unimernet_tiny.pth`. All seven match the pinned Git blob IDs or
LFS SHA256, checked as opaque bytes only. Their SHA256 hashes are in the public
manifest under `phase2.structural.model_assets`.

Complete upstream source and LICENSE are retained. All191 source blobs were checked
against the pinned official Git tree. The source license is Apache-2.0 with individual
file notices retained; the model README/metadata declares Apache-2.0. Runtime and
wheel license material remain in their archives/extracted files. Hash/provenance
checks are not an independent publisher-authenticity or vulnerability audit.

## Additional acquisition and original lineage

`transfer.json` is unchanged. All165 old successful downloads and their hashes,
the failed HTTP404 reservation, and original failed imports are preserved.
Snapshots: `$SETUP/evidence/phase1-{transfer,verification,manifest}.json`,
`phase1-setup.md`, with SHA256 lineage in `phase1-lineage.json`.
The public manifest retains the original `artifacts` and `verification` entries;
its original `budget` is explicitly historical, not current total accounting.

- Historical final-response bytes: **555,213,559**; charged555,313,559 including
  the100,000-byte HTTP404 reservation. Intermediate redirect traffic remains
  unknown and accepted as a limitation. No historical compliance claim is made.
- Separate new ledger: `$SETUP/transfer-phase2.json`.
- Additional acquisition: **436,095,767 bytes**,16 successful artifacts,
  versus **2,147,483,648 bytes (2 GiB)** authorized. No new failures or retries.
- `fetch_phase2.py` uses `http.client`, not urllib's automatic redirect handler.
  It manually follows at most9 responses, closes redirect/error responses without
  reading their bodies, and records zero application body reads for each redirect.
  Every request reserves its maximum plus a one-byte overflow probe before network
  access; failures keep the full reservation. Final Content-Length and streaming
  caps are checked, with25s socket and240s total request timeouts, no retries.
  Accounting measures downloaded application response bodies, not HTTP headers,
  TLS framing, TCP retransmissions or bytes buffered below the application API.
- Four deterministic tests exercised redirect chaining, no error-body reads,
  bounded redirect loops and non-HTTPS rejection with fake transports only;
  no test network/budget consumption.

Do not resume historical `fetch.py` / `acquire.py`, whose accounting was incomplete.
No further acquisition occurred after the import crash.

## Offline installation and disk budget

Old candidates were rehashed before reuse. Only four additional dependency wheels
and their PyPI metadata were needed: pip24.0, ninja1.11.1.1, einops0.8.0 and
sentencepiece0.2.0. Three old sdists (ANTLR4, FairScale, iopath) were built into local
pure-Python wheels after inspecting their setup metadata; CUDA extensions disabled.
Built-wheel hashes and all selected wheel hashes are in the lock and resolution report.

Selected core versions: `torch==2.2.2+cpu`, `torchvision==0.17.2+cpu`,
`transformers==4.42.4`, `numpy==1.26.4`, `albumentations==1.4.4`,
`omegaconf==2.3.0`, `timm==0.9.16`. Only `opencv-python-headless==4.9.0.80`
was installed; the old overlapping GUI OpenCV wheel is retained but excluded.
This is a dependency-closed **selected inference environment**, not installation of
the upstream package's full GUI/training extras or an edited upstream source tree.

Bootstrap/build/resolution/install used a clean environment, local HOME/TMPDIR/XDG/
HF/Torch/Matplotlib paths, pip `--isolated --no-index --no-cache-dir`, and network-disabled
`bwrap` with a read-only host filesystem and only `$SETUP` writable. Install used
`--require-hashes --no-compile`; offline resolution and install reports are retained.
No network-based installer resolution, global installer or global mutation occurred.

Disk limit is **6,442,450,944 bytes (6 GiB)** including all old/new archives, wheels,
source, runtime, venv, evidence, directories and cache/temp copies. Recorded allocated
disk at verification was **2,749,276,160 bytes**, logical measurement in the manifest;
a final measurement is recorded under `phase2.final_disk` after documentation updates.
Acquisition checked current disk plus full download reservation before each request.
Build/install preflight used expanded archive sizes with duplicate/temp allowances;
the install reservation was4,967,335,910 additional bytes, current disk1,187,803,136,
together below the cap. No reclamation/deletion was needed or performed by the worker;
pip cleaned its own ephemeral build directories.

**Disk enforcement limitation:** these are preflight reservations and before/after
measurements, not a filesystem quota or continuous peak-usage proof. Initial venv
creation's32MiB estimate was too low (observed growth65,368,064 bytes, still far below
6GiB); the script was corrected to128MiB without rerunning bootstrap. No disk-limit
crossing was observed. This evidence must not be presented as a hard quota proof.

## Historical phase2 verification (before bounded correction)

The following commands/results describe the preserved original run. They are not
instructions to repeat the exhausted smoke allowance; use the read-only check above.

```sh
timeout 20s python3 -I -B experiments/m2b/private/unimernet-setup/test_redirect_phase2.py
timeout 360s experiments/m2b/private/unimernet-setup/runtime/python/bin/python3 -I -B experiments/m2b/private/unimernet-setup/verify_phase2.py
```

The verification command hashes old/new downloads, pinned source/model blobs,
resolved artifacts and installed RECORD files, then executes one official-path import
smoke, pip check and pip freeze sequentially (90s per child). Child network is disabled
by bwrap; `$SETUP/models` is hidden. A Python audit hook additionally rejects checkpoint,
image and PDF reads and network connects. After importing torch, the smoke replaces
`torch.load`, `torch.jit.load` and `torch.nn.Module.__init__` with refusal functions.
It does not instantiate tokenizers/processors or call model methods. These guards
are bounded setup precautions, **not an inference sandbox/security proof**.

Observed commands/results (full argv/stdout/stderr preserved in JSON):

| Command | Exit / result |
| --- | --- |
| `test_redirect_phase2.py` | exit0; stdout empty; stderr4 tests OK |
| `provision_phase2.py bootstrap` | exit0; venv and pinned bootstrap installed; stderr empty |
| `provision_phase2.py build` | exit0;3 pure-Python wheels built; stderr empty |
| `provision_phase2.py resolve` | exit0;82 packages resolved offline; stderr empty |
| `provision_phase2.py install` | exit0; selected locked dependencies installed; stderr empty |
| `verify_phase2.py` | **exit1**, overall partial |
| structural/hash portion | pass:165 old +16 new downloads,191 source blobs,25,763 installed RECORD hashes |
| official-path import smoke | **exit139, stdout empty, stderr empty**; native crash location unknown |
| offline `pip --isolated check` | exit0; `No broken requirements found.\n`; stderr empty |
| offline `pip --isolated freeze --all` | exit0;82 entries retained verbatim; stderr empty |

The smoke requested `numpy`, `cv2`, `torch`, `torchvision`, `PIL.Image`, `omegaconf`,
`transformers`, `unimernet.common.config`, `unimernet.tasks`, `unimernet.processors`,
`unimernet.models.unimernet.unimernet`, its `encoder_decoder` and `processor`, and
`unimernet.processors.formula_processor`. Since buffered output was empty at the
crash, **none of these imports is claimed verified**, and CPU build/runtime
compatibility remains unresolved. No speculative dependency replacement or repeated
smoke was attempted after this failure.

Evidence: `$SETUP/evidence/{provision-phase2,resolution-phase2,install-phase2,verification-phase2}.json`.
Original failed history remains preserved; do not run historical `verify.py`,
`check.py` or further import-smoke commands against the new manifest under this allowance.

## S3 / S4 / S5 self-review and remaining limits

- **S3:** original formula/evidence untouched; no extraction/manual substitution,
  rendering, transcription or mathematical-validity claim.
- **S4:** additional public acquisition explicitly authorized; no case data sent
  externally, no unrelated file changes. Historical gap remains disclosed.
- **S5:** pinned source/runtime/dependencies and complete tiny assets present;
  package metadata, hashes and all14 official-path imports pass under the narrow
  setup guard. This completes import-only self-verification, not model functionality.
  Historical transfer uncertainty and absence of a hard peak-disk quota proof remain
  disclosed; no retroactive budget proof is claimed.
- Risk **item5**: the fresh independent fallback audit described below found no setup-only blocker. This is not native review approval or an inference-safety verdict.
- Import success does not establish checkpoint compatibility, model safety,
  image-processing compatibility, formula transcription quality or mathematical validity.
- No formula retry or comparator change is implied by import-only setup success. Any subsequent probe must record its own prospective authorization and budget.

## Independent setup-only audit

Fresh task `mvduk1ao-8-rlqq` audited S5 preparation and preservation of S3/S4. The configured verifier could not launch, so a separate `gentle-ai-worker` session was used as an auditor with all writes explicitly prohibited. Writer tools were available; read-only behavior was procedural, not runtime-enforced. No files changed and manifest/ledger hashes plus Git status were identical before and after.

The auditor independently checked 165 historical and 16 phase2 artifacts, 191 official source blobs, 25,763 installed RECORD hashes and all 82 installed versions against the hash lock. Five in-memory activation-guard/redirect tests passed. The recorded 14-import success was checked against the inspected source without rerunning official imports. Additional bytes and current disk usage were within the accepted limits. No setup-only blocker was reproduced.

This audit excludes checkpoint compatibility, inference isolation, extraction, rendering and scientific validity. Historical transfer uncertainty and measured/preflight (rather than hard-quota) disk accounting remain disclosed. The setup namespace exposed the host root read-only; it must not be represented as a confidential inference sandbox.
