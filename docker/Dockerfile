# Isolated development container: everything the repo needs to build, test and
# try the Pi integration (#13) without touching the host's gentle-shell/Pi config.
# Floor of the declared runtime matrix is Node 22 (CI also runs 24).
ARG NODE_VERSION=22
FROM node:${NODE_VERSION}-bookworm-slim

# poppler: the harness tests read PDFs with pdfinfo/pdftotext.
# pandoc + xetex: M6 builds html/docx/pdf. git: the work tree is a clone.
RUN apt-get -o Acquire::Retries=5 update \
 && apt-get -o Acquire::Retries=5 install -y --no-install-recommends \
      git ca-certificates curl poppler-utils pandoc \
      texlive-xetex texlive-latex-recommended texlive-fonts-recommended lmodern \
 && rm -rf /var/lib/apt/lists/*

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
WORKDIR /work
CMD ["bash"]
