#!/usr/bin/env bash
# Isolated dev container for gentle-science.
#   docker/devcontainer.sh build     build the image
#   docker/devcontainer.sh init      clone the repo into the volume and install (needs network once)
#   docker/devcontainer.sh shell     interactive shell in the container
#   docker/devcontainer.sh test      pnpm test, typecheck and lint inside the container
#   docker/devcontainer.sh pi        run `pi -e ./packages/harness` and `pi list` (#13)
#   docker/devcontainer.sh grobid    start GROBID 0.9.1 (pinned image) beside the container; reachable at 127.0.0.1:8070
#   docker/devcontainer.sh grobid-stop
#   docker/devcontainer.sh reset     delete the volume (the host repo is never modified)
# The host repo is mounted read-only at /src; the work tree is a clone in the
# named volume gs-work. Nothing from ~/.pi, ~/.gentle-shell or ~/.claude is mounted.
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
# GROBID runs as a companion container from the image the experiments pin by digest.
# While it runs, the dev container joins its network namespace, so the experiment scripts'
# http://127.0.0.1:8070 works unchanged. Nothing is published to the host.
grobid_image=docker.io/grobid/grobid@sha256:eb306e6d494f6f7e89b35bbaf3b4925afd58c6a5638c775f2a1c35bfd3c5db0d
grobid_up() { [ -n "$(docker ps -q -f name='^gs-grobid$')" ]; }
run() { ensure_net; local n="$net"; grobid_up && n="container:gs-grobid"; docker run --rm -t --network "$n" --user "$(id -u):$(id -g)" -v "$here:/src:ro" -v "$vol:/work" -v "$vol-tectonic:/home/dev/.cache/Tectonic" -w /work -e COREPACK_ENABLE_DOWNLOAD_PROMPT=0 "$@"; }
case "${1:-shell}" in
  build) docker build --network host -f "$here/docker/Dockerfile" --build-arg UID="$(id -u)" --build-arg GID="$(id -g)" -t "$image" "$here/docker" ;;
  init)  run "$image" bash -ec 'git config --global --add safe.directory /src; test -d .git || git clone --no-hardlinks /src .; pnpm install --frozen-lockfile && pnpm typecheck' ;;
  shell) run "$image" bash ;;
  test)  run "$image" bash -ec 'pnpm test && pnpm typecheck && pnpm lint' ;;
  pi)    run "$image" bash -ec 'command -v pi && pi --version; pi -e ./packages/harness --help >/dev/null 2>&1; echo "pi -e exit=$?"; pi list; echo "pi list exit=$?"' ;;
  grobid) ensure_net; grobid_up || docker run -d --rm --name gs-grobid --network "$net" --ulimit core=0 "$grobid_image" >/dev/null
          for _ in $(seq 1 90); do
            docker run --rm --network container:gs-grobid "$image" curl -sf http://127.0.0.1:8070/api/isalive >/dev/null 2>&1 && { echo "grobid alive"; exit 0; }; sleep 2
          done; echo "grobid did not become alive" >&2; exit 1 ;;
  grobid-stop) docker stop gs-grobid >/dev/null 2>&1 || true ;;
  reset) docker stop gs-grobid >/dev/null 2>&1 || true; docker volume rm "$vol" "$vol-tectonic"; docker network rm "$net" 2>/dev/null || true ;;
  *) sed -n '2,10p' "$0"; exit 2 ;;
esac
