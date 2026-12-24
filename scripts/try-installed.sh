#!/bin/sh
# Starts the AppImage in /pkg on a system that has nothing of ours, as a person who is not root. Run in a container by
# .github/workflows/package.yml: a container has no desktop, so the libraries every desktop brings are put in first.
# The window has no screen; its page is asked for by its address.
set -eu
if command -v apt-get >/dev/null; then
  apt-get update -q >/dev/null
  gtk=$(apt-cache show libgtk-3-0t64 >/dev/null 2>&1 && echo libgtk-3-0t64 || echo libgtk-3-0)
  sound=$(apt-cache show libasound2t64 >/dev/null 2>&1 && echo libasound2t64 || echo libasound2)
  DEBIAN_FRONTEND=noninteractive apt-get install -yq "$gtk" "$sound" libnss3 libgbm1 curl >/dev/null
else
  dnf install -yq gtk3 nss alsa-lib mesa-libgbm curl util-linux >/dev/null
fi
useradd -m person
cp /pkg/*.AppImage /home/person/Kinquiria.AppImage
chmod 755 /home/person/Kinquiria.AppImage
# A container has no FUSE, which mounts the file on a desktop: here it is unpacked instead.
su person -c 'cd; APPIMAGE_EXTRACT_AND_RUN=1 ./Kinquiria.AppImage --ozone-platform=headless --remote-debugging-port=9222 >/tmp/kq.log 2>&1 &'
for _ in $(seq 90); do
  pages=$(curl -s http://127.0.0.1:9222/json || true)
  if echo "$pages" | grep -q '"title": "Kinquiria'; then echo "it starts:"; echo "$pages" | grep -E '"(title|url)"'; exit 0; fi
  sleep 1
done
echo "it did not open its window"; echo "${pages:-}"; tail -40 /tmp/kq.log; exit 1
