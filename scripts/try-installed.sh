#!/bin/sh
# Installs the package in /pkg on a system that has nothing of ours, and starts it as a person who is not root.
# Run in a container by .github/workflows/package.yml. The window has no screen; its page is asked for by its address.
set -eu
if command -v apt-get >/dev/null; then
  apt-get update -q >/dev/null
  DEBIAN_FRONTEND=noninteractive apt-get install -yq /pkg/*.deb curl >/dev/null
else
  dnf install -yq /pkg/*.rpm curl >/dev/null
fi
missing=$(find /opt/Kinquiria -maxdepth 1 -type f -perm -u+x -exec ldd {} + 2>/dev/null | grep "not found" || true)
[ -z "$missing" ] || { echo "libraries missing: $missing"; exit 1; }
useradd -m person
su person -c 'kinquiria --ozone-platform=headless --remote-debugging-port=9222 >/tmp/kq.log 2>&1 &'
for _ in $(seq 60); do
  pages=$(curl -s http://127.0.0.1:9222/json || true)
  if echo "$pages" | grep -q '"title": "Kinquiria'; then echo "it starts:"; echo "$pages" | grep -E '"(title|url)"'; exit 0; fi
  sleep 1
done
echo "it did not open its window"; echo "${pages:-}"; tail -40 /tmp/kq.log; exit 1
