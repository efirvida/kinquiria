#!/usr/bin/env bash
set -euo pipefail
set +x
cd "$(dirname "$0")/../.."
if ! docker info >/dev/null 2>&1 && command -v sg >/dev/null && [[ -z "${DEVC_SG:-}" ]]; then
  DEVC_SG=1 exec sg docker -c "$(printf '%q ' bash experiments/agent-runtime-spike/run.sh "$@")"
fi
if ! docker info >/dev/null 2>&1; then printf 'FAIL: Docker unreachable\n'; exit 1; fi
# Only the authorized credential file is mounted; never forward Docker diagnostics.
if ! docker run --rm -i --pull=never --network gs-net \
  -e DEVC_UID="$(id -u)" -e DEVC_GID="$(id -g)" \
  --mount "type=bind,src=$PWD/experiments/agent-runtime-spike,dst=/spike,readonly" \
  --mount type=bind,src=/home/efirvida/.gentle-shell/agent/auth.json,dst=/auth/auth.json,readonly \
  --mount type=volume,src=gs-work,dst=/work --tmpfs /tmp:mode=1777 \
  -w /work gentle-science-dev node /spike/run.mjs "$@" 2>/dev/null; then
  printf 'FAIL: container or experiment failed (raw diagnostics suppressed)\n'; exit 1
fi
