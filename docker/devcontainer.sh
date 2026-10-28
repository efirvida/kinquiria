#!/usr/bin/env bash
# Isolated dev container for gentle-science: one image, one container.
#   docker/devcontainer.sh build     build the image
#   docker/devcontainer.sh init      clone the repo into the volume and install (needs network once)
#   docker/devcontainer.sh shell     interactive shell in the container
#   docker/devcontainer.sh exec CMD  run one command in the container (GROBID=1 starts GROBID first)
#   docker/devcontainer.sh test      pnpm test, typecheck and lint inside the container
#   docker/devcontainer.sh pi        run `pi -e ./packages/harness` and `pi list` (#13)
#   docker/devcontainer.sh grobid    check GROBID 0.9.1 inside the container (starts it, processes a PDF)
#   docker/devcontainer.sh reset     delete the volumes and the network (the host repo is never modified)
# GROBID is in the same container but starts only when asked: GROBID=1 docker/devcontainer.sh shell
# (or test). It listens on 127.0.0.1:8070 inside the container and publishes nothing to the host.
# The host repo is mounted read-only at /src; the work tree is a clone in the named volume
# gs-work. Nothing from ~/.pi, ~/.gentle-shell or ~/.claude is mounted.
set -euo pipefail
# This shell may predate `usermod -aG docker`; re-run under the docker group if the socket is denied.
if ! docker info >/dev/null 2>&1 && command -v sg >/dev/null && [ -z "${DEVC_SG:-}" ]; then
  DEVC_SG=1 exec sg docker -c "$(printf '%q ' "$0" "$@")"
fi
here="$(cd "$(dirname "$0")/.." && pwd)"
image=gentle-science-dev
vol=gs-work
# Behind a VPN (tun0, MTU 1412) the default docker0 bridge (MTU 1500) black-holes large
# downloads. Build on the host network; run on a private bridge with a lower MTU.
net=gs-net
ensure_net() { docker network inspect "$net" >/dev/null 2>&1 || docker network create --opt com.docker.network.driver.mtu=1400 "$net" >/dev/null; }
# The entrypoint runs as root (to start GROBID when asked), then drops to the host uid.
run() {
  ensure_net
  docker run --rm -t --network "$net" -e DEVC_UID="$(id -u)" -e DEVC_GID="$(id -g)" \
    -e START_GROBID="${GROBID:-0}" -e COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    -v "$here:/src:ro" -v "$vol:/work" -v "$vol-tectonic:/home/dev/.cache/Tectonic" -w /work "$@"
}
case "${1:-shell}" in
  build) docker build --network host -f "$here/docker/Dockerfile" --build-arg UID="$(id -u)" --build-arg GID="$(id -g)" -t "$image" "$here/docker" ;;
  init)  run "$image" bash -ec 'git config --global --add safe.directory /src; test -d .git || git clone --no-hardlinks /src .; pnpm install --frozen-lockfile && pnpm typecheck' ;;
  shell) run -i "$image" bash ;;
  exec)  shift; run "$image" bash -ec "$*" ;;
  test)  run "$image" bash -ec 'pnpm test && pnpm typecheck && pnpm lint' ;;
  pi)    run "$image" bash -ec 'command -v pi && pi --version; pi -e ./packages/harness --list-models 2>&1 | head -3; pi list' ;;
  grobid) GROBID=1 run "$image" bash -ec 'curl -s http://127.0.0.1:8070/api/version; echo; p=$(ls /src/_tmp_/papers/*Jost*.pdf); curl -sS -m 120 --fail -F "input=@$p" -F segmentSentences=1 -F teiCoordinates=s http://127.0.0.1:8070/api/processFulltextDocument | wc -c' ;;
  reset) docker volume rm "$vol" "$vol-tectonic"; docker network rm "$net" 2>/dev/null || true ;;
  *) sed -n '2,14p' "$0"; exit 2 ;;
esac
