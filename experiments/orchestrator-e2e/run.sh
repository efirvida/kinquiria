#!/usr/bin/env bash
# Reuses the spike's container/group execution pattern. Credential setup is parent-owned.
set -euo pipefail
set +x
cd "$(dirname "$0")/../.."
if ! docker info >/dev/null 2>&1 && command -v sg >/dev/null && [[ -z "${DEVC_SG:-}" ]]; then
  DEVC_SG=1 exec sg docker -c "$(printf '%q ' bash experiments/orchestrator-e2e/run.sh "$@")"
fi
docker exec -u "$(id -u):$(id -g)" gs-e2e bash -ec 'cd /src-e2e && tar --exclude=./node_modules --exclude="./packages/*/node_modules" --exclude="./packages/*/dist" --exclude=./.git -cf - . | tar -C /tmp/gs -xf - && cd /tmp/gs && node_modules/.bin/tsc --build'
docker exec -u "$(id -u):$(id -g)" -w /tmp/gs gs-e2e node experiments/orchestrator-e2e/run.mjs "$@"
