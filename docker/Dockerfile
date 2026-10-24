# Isolated development container: everything the repo needs to build, test and
# try the Pi integration (#13) without touching the host's gentle-shell/Pi config.
# Floor of the declared runtime matrix is Node 22 (CI also runs 24).
ARG NODE_VERSION=22
FROM node:${NODE_VERSION}-bookworm-slim

# poppler: the harness tests read PDFs with pdfinfo/pdftotext.
# pandoc: M6 builds html/docx/pdf. git: the work tree is a clone.
RUN apt-get -o Acquire::Retries=5 update \
 && apt-get -o Acquire::Retries=5 install -y --no-install-recommends \
      git ca-certificates curl poppler-utils pandoc \
 && rm -rf /var/lib/apt/lists/*

# Tectonic is the PDF engine (pandoc --pdf-engine tectonic): one 10 MB static binary
# instead of ~300 MB of TeX Live. It downloads the LaTeX packages a document needs on
# first use into ~/.cache/Tectonic, so a PDF build needs network the first time.
# The tarball is pinned by sha256 (taken from the release when first adopted).
ARG TECTONIC_VERSION=0.17.0
ARG TECTONIC_SHA256=8533d07f9ccbd7a65824b9e0459041bca34af1eb33daba48f59215593753a3b7
RUN curl -fsSL -o /tmp/tectonic.tgz \
      "https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%40${TECTONIC_VERSION}/tectonic-${TECTONIC_VERSION}-x86_64-unknown-linux-musl.tar.gz" \
 && echo "${TECTONIC_SHA256}  /tmp/tectonic.tgz" | sha256sum -c - \
 && tar -xzf /tmp/tectonic.tgz -C /usr/local/bin tectonic && rm /tmp/tectonic.tgz \
 && tectonic --version

# pnpm pinned to the repo's packageManager.
RUN corepack enable && corepack prepare pnpm@11.1.1 --activate

# Pi lives only in this image. Its config is under the container user's own HOME.
RUN npm install --global @earendil-works/pi-coding-agent

# Same uid/gid as the host user, so files written to a bind mount stay yours.
ARG UID=1000
ARG GID=1000
RUN (getent group ${GID} || groupadd -g ${GID} dev) \
 && (getent passwd ${UID} && userdel -r $(getent passwd ${UID} | cut -d: -f1) || true) \
 && useradd -m -u ${UID} -g ${GID} -s /bin/bash dev \
 && mkdir -p /work && chown dev:${GID} /work
USER dev
ENV HOME=/home/dev
RUN mkdir -p /home/dev/.cache/Tectonic
WORKDIR /work
CMD ["bash"]
