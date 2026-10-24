#!/usr/bin/env bash
# Isolated dev container for gentle-science.
#   docker/devcontainer.sh build     build the image
#   docker/devcontainer.sh init      clone the repo into the volume and install (needs network once)
#   docker/devcontainer.sh shell     interactive shell in the container
#   docker/devcontainer.sh test      pnpm test, typecheck and lint inside the container
#   docker/devcontainer.sh pi        run `pi -e ./packages/harness` and `pi list` (#13)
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
run() { ensure_net; docker run --rm -t --network "$net" --user "$(id -u):$(id -g)" -v "$here:/src:ro" -v "$vol:/work" -v "$vol-tectonic:/home/dev/.cache/Tectonic" -w /work -e COREPACK_ENABLE_DOWNLOAD_PROMPT=0 "$@"; }
case "${1:-shell}" in
  build) docker build --network host -f "$here/docker/Dockerfile" --build-arg UID="$(id -u)" --build-arg GID="$(id -g)" -t "$image" "$here/docker" ;;
  init)  run "$image" bash -ec 'git config --global --add safe.directory /src; test -d .git || git clone --no-hardlinks /src .; pnpm install --frozen-lockfile && pnpm typecheck' ;;
  shell) run "$image" bash ;;
  test)  run "$image" bash -ec 'pnpm test && pnpm typecheck && pnpm lint' ;;
  pi)    run "$image" bash -ec 'command -v pi && pi --version; pi -e ./packages/harness --help >/dev/null 2>&1; echo "pi -e exit=$?"; pi list; echo "pi list exit=$?"' ;;
  reset) docker volume rm "$vol" "$vol-tectonic"; docker network rm "$net" 2>/dev/null || true ;;
  *) sed -n '2,10p' "$0"; exit 2 ;;
esac
