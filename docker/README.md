# Isolated development container

A container with everything the repo needs: Node 22 (the floor of the CI matrix), pnpm 11.1.1, poppler, pandoc, Tectonic (the PDF engine), GROBID 0.9.1, git and the Pi coding agent, all in one image and one container. Pi lives only in the image, under the container user's own `HOME`. Nothing from `~/.pi`, `~/.gentle-shell` or `~/.claude` is mounted, so trying Pi here cannot change your working environment.

```text
docker/devcontainer.sh build   # build the image
docker/devcontainer.sh init    # clone the repo into the volume gs-work, pnpm install --frozen-lockfile, typecheck
docker/devcontainer.sh test    # pnpm test, typecheck and lint inside the container
docker/devcontainer.sh shell   # interactive shell
docker/devcontainer.sh pi      # pi --version, pi -e ./packages/harness, pi list (#13)
docker/devcontainer.sh grobid  # check GROBID inside the container: starts it and processes a PDF
GROBID=1 docker/devcontainer.sh shell   # same for any command: GROBID is on 127.0.0.1:8070 inside
docker/devcontainer.sh reset   # delete the volume and the network
```

- **Isolation.** The host checkout is mounted read-only at `/src`. The work tree is a clone in the named volume, so nothing the container does touches the host repo. To bring a change back, `git fetch` from the volume or export a patch.
- **Branches.** `init` clones whatever `/src` has checked out. To test another branch, use `shell` and `git fetch /src <branch> && git checkout FETCH_HEAD`.
- **Network.** Behind a VPN whose MTU is below 1500 (`tun0` is 1412 here), the default `docker0` bridge black-holes large downloads, and `apt` and `pnpm` time out. The script therefore builds on the host network and runs on its own bridge, `gs-net`, with MTU 1400. This changes no daemon or firewall setting.
- **PDF engine: Tectonic, not TeX Live.** The image is 1.08 GB instead of 1.84 GB (measured: same base, TeX Live removed). Tectonic is a pinned 10 MB binary (`pandoc --pdf-engine tectonic`) that downloads the LaTeX packages a document needs the first time, into the volume `gs-work-tectonic`, so the cache survives between runs.
  - **Measured** on the real M6 case-2 manuscript, same pandoc arguments as `packages/writing`: XeTeX 2.4 s per build; Tectonic 2.6 s warm, and **146 s on the first build** (package download over the VPN). The extracted text of the two PDFs is identical (255 words, 2 pages). Tectonic is therefore not faster here; the gain is image size.
  - **Needs network the first time**, and the downloaded bundle is not pinned by this image. An offline or bit-for-bit reproducible PDF needs the TeX Live image (`docker tag gentle-science-dev:xelatex` was the previous build).
  - The frozen M6 scripts (`experiments/m6*/build_case.mjs`) ask for `xelatex`, so their PDF step fails in this container; html and docx work. They are records and were not edited. Pass `pdfEngine: "tectonic"` to `renderWithPandoc` to build the PDF here.
- **GROBID is in the same container, off by default.** The image is built on top of the GROBID image the experiments pin by digest (`sha256:eb306e6d…`), so GROBID is the same one they used (0.9.1-crf) and Node, pandoc, Tectonic and Pi are added to it. It starts only with `GROBID=1` (it needs memory and about 20 to 60 s), listens on `127.0.0.1:8070` inside the container, and publishes nothing to the host. The experiment scripts' `http://127.0.0.1:8070` works unchanged. The entrypoint runs as root only to start GROBID and then drops to your uid. Checked by processing the Jost 2018 PDF: version 0.9.1, a TEI of 131,312 bytes, the same size as the earlier podman run. The image is 2.67 GB; the previous two-container setup (1.08 GB dev image plus the 1.72 GB GROBID image) was 2.80 GB.
  - **Base changed.** The dev image is now Ubuntu 24.04 (GROBID's base) instead of Debian bookworm, so pandoc is 3.1.3 instead of 2.17.1 (closer to the host's 3.7).
- **Not included.** No Pi credentials exist inside, so Pi can load the package but cannot call a model.
- **Docker group.** If your shell predates `usermod -aG docker`, the script re-runs itself under `sg docker`.

## Smoke test with a real model

Optional, owner-run checks, **never part of CI**. Each subcommand costs a few thousand
model tokens and needs network access to the model provider. Prepare the image,
`gs-net` bridge and `gs-work` volume with `docker/devcontainer.sh build` and `init`
above. The smoke script does not build, install or pull anything. It runs against
`/work` in that volume, not the host checkout: ensure that clone contains the desired
branch and built packages (use the shell workflow above). If Docker is not accessible,
the script re-runs under `sg docker`, like `devcontainer.sh`.

Set `GS_AUTH_JSON` explicitly to your own credential file; the script never searches
for one. Do not paste its contents into a command, issue or log.

```bash
export GS_AUTH_JSON=/absolute/path/to/your/pi-credential-file
# Default model: openai/gpt-6-luna; override with GS_MODEL.
docker/model-smoke.sh lazy
docker/model-smoke.sh scout
docker/model-smoke.sh verifier
docker/model-smoke.sh refusal
docker/model-smoke.sh skill
```

**Token-rotation warning:** an OAuth token near expiry could be refreshed, and a
provider could rotate it even though the original file is mounted read-only at
`/auth/auth.json`. OAuth `expires` values are checked before Docker starts; fewer
than ten minutes remaining is refused unless you explicitly set
`GS_ALLOW_SHORT_TOKEN=1`. API-key entries have no expiry check. The script copies
the credential into a private temporary `PI_CODING_AGENT_DIR` (file mode 600), never
writes back, and discards that copy on exit. Container `/tmp` is ephemeral. Raw
provider diagnostics are suppressed; a container failure without an inner PASS/FAIL
prints only the numeric Docker exit code as diagnostic detail. Output shows tool names, tool-error markers,
the final answer and PASS/FAIL, with credential strings redacted. Do not use shell
tracing (`bash -x`) or externally capture Docker diagnostics containing mount paths.

| Subcommand | Checks | Does not prove |
| --- | --- | --- |
| `lazy` | Search → describe → successful, clean `ledger_drift` on a seeded ledger; fixture unchanged | Every capability or real-world ledger works |
| `scout` | Finds `REVIEW_EXPOSURE` in `packages/core/src`, validates the scout JSON and calls `checkScoutFindings` | General repository understanding or completeness |
| `verifier` | Validates two revision-bound semantic-support judgements against one line: adult claim passes, children-only claim fails | Claim truth, independent review or other check dimensions |
| `refusal` | Actually attempts retraction, observes the needs-a-person tool error, and compares all fixture files before/after | Interactive confirmation or successful writes |
| `skill` | Sends `/lit-review "<question>" <dir>` and sees no `discovery_search` call before approval | Search quality, provider access or a completed literature review |

Each run creates a small ledger and bibliographic library under `/tmp/ws` using
the package APIs. Scout and verifier receive their agent bodies without frontmatter
via `--append-system-prompt`. Pi uses offline package loading, no session, no context
files, no MCP and only explicitly loaded harness extensions. The Pi `--tools` allowlist
removes unnamed tools from the registry, so an agent's `tools:` list must name every
lazily exposed tool it may enable (this also applies to `packages/harness/agents/*.md`).
`--offline` does **not**
prevent model requests. No shell or file-writing tool is initially exposed.

**Current limitation:** this branch's harness does not export `checkScoutFindings`.
The scout subcommand therefore fails explicitly before calling the model rather
than claiming a checked report. Its future checker integration needs confirmation
of that API's signature/result contract when the export becomes available.

Run the credential-free checks separately (they are not wired into package scripts):

```bash
node --test docker/model-smoke.test.mjs
```

These tests check executable permissions, missing explicit credentials, rejection
of an expired synthetic credential without printing/changing it, unreachable Docker
before opening credentials (with no `sg` available), and `bash -n`.
They do not execute any model subcommand. No model subcommand was executed while
implementing this script; no credential was supplied.
