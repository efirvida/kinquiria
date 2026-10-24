# Isolated development container

A container with everything the repo needs: Node 22 (the floor of the CI matrix), pnpm 11.1.1, poppler, pandoc with XeTeX, git and the Pi coding agent. Pi lives only in the image, under the container user's own `HOME`. Nothing from `~/.pi`, `~/.gentle-shell` or `~/.claude` is mounted, so trying Pi here cannot change your working environment.

```text
docker/devcontainer.sh build   # build the image
docker/devcontainer.sh init    # clone the repo into the volume gs-work, pnpm install --frozen-lockfile, typecheck
docker/devcontainer.sh test    # pnpm test, typecheck and lint inside the container
docker/devcontainer.sh shell   # interactive shell
docker/devcontainer.sh pi      # pi --version, pi -e ./packages/harness, pi list (#13)
docker/devcontainer.sh reset   # delete the volume and the network
```

- **Isolation.** The host checkout is mounted read-only at `/src`. The work tree is a clone in the named volume, so nothing the container does touches the host repo. To bring a change back, `git fetch` from the volume or export a patch.
- **Branches.** `init` clones whatever `/src` has checked out. To test another branch, use `shell` and `git fetch /src <branch> && git checkout FETCH_HEAD`.
- **Network.** Behind a VPN whose MTU is below 1500 (`tun0` is 1412 here), the default `docker0` bridge black-holes large downloads, and `apt` and `pnpm` time out. The script therefore builds on the host network and runs on its own bridge, `gs-net`, with MTU 1400. This changes no daemon or firewall setting.
- **Not included.** GROBID (M6 locator checks) is a separate image and is not part of this container. No Pi credentials exist inside, so Pi can load the package but cannot call a model.
- **Docker group.** If your shell predates `usermod -aG docker`, the script re-runs itself under `sg docker`.
