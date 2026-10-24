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
