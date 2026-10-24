# Isolated development container, one image, one container: the repo's toolchain, the Pi
# coding agent and GROBID, so nothing here touches the host's gentle-shell/Pi config.
#
# The base is the GROBID image the experiments pin by digest, so GROBID is byte for byte
# the one they were run against (0.9.1-crf). Node comes from the official Node image.
ARG GROBID_IMAGE=docker.io/grobid/grobid@sha256:eb306e6d494f6f7e89b35bbaf3b4925afd58c6a5638c775f2a1c35bfd3c5db0d
ARG NODE_VERSION=22
FROM node:${NODE_VERSION}-bookworm-slim AS node

FROM ${GROBID_IMAGE}
# Node 22 is the floor of the CI matrix (CI also runs 24).
COPY --from=node /usr/local/bin /usr/local/bin
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules

# poppler: the harness tests read PDFs with pdfinfo/pdftotext. pandoc: M6 html/docx/pdf.
# ripgrep and fd: Pi's grep and find tools need rg and fd (offline it cannot download them), so a
# model in this container cannot search files without them.
RUN apt-get -o Acquire::Retries=5 update \
 && apt-get -o Acquire::Retries=5 install -y --no-install-recommends \
      git ca-certificates curl poppler-utils pandoc util-linux ripgrep fd-find \
 && ln -s "$(command -v fdfind)" /usr/local/bin/fd \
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
 && tar -xzf /tmp/tectonic.tgz -C /usr/local/bin tectonic \
 && rm /tmp/tectonic.tgz \
 && tectonic --version

# pnpm pinned to the repo's packageManager.
# (the Node image's yarn/yarnpkg symlinks point at /opt/yarn-*, which is not copied)
RUN rm -f /usr/local/bin/yarn /usr/local/bin/yarnpkg \
 && corepack enable && corepack prepare pnpm@11.1.1 --activate

# Pi lives only in this image. Its config is under the container user's own HOME.
RUN npm install --global @earendil-works/pi-coding-agent

# Same uid/gid as the host user, so files written to a bind mount stay yours.
ARG UID=1000
ARG GID=1000
RUN (getent group ${GID} || groupadd -g ${GID} dev) \
 && (getent passwd ${UID} && userdel -r $(getent passwd ${UID} | cut -d: -f1) || true) \
 && useradd -m -u ${UID} -g ${GID} -s /bin/bash dev \
 && mkdir -p /work /home/dev/.cache/Tectonic \
 && chown ${UID}:${GID} /work /home/dev/.cache /home/dev/.cache/Tectonic

# The entrypoint starts as root only to launch GROBID (it writes under /opt/grobid),
# then drops to the host uid for everything you run.
COPY devc-entry /usr/local/bin/devc-entry
RUN chmod +x /usr/local/bin/devc-entry
ENV HOME=/home/dev
WORKDIR /work
ENTRYPOINT ["/tini", "-s", "--", "/usr/local/bin/devc-entry"]
CMD ["bash"]
