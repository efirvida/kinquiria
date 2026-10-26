# Live driving of the real app

Not part of `pnpm test`: these scripts use the real server, the real providers and a real model, so they need a network and your credentials. They exist to reproduce what a person sees without a person.

```sh
cp -a ~/gs-demo /tmp/gs-live          # a copy; the demo is never touched
pnpm --filter @gentle-science/workbench-app build
node -e 'import("./tests/live/lib.mjs").then(async ({start}) => { const {page, open, shot, stop} = await start(); await open("#/discover"); await shot("discover"); await stop(); })'
```

`start()` runs `workbench-server/dist/http-entry.js` over the copy with the built renderer and returns a Playwright `page`. Screenshots go to `/tmp/gs-live/shots/`. Rebuild the renderer after every change: a stale `dist/renderer` shows the old UI.
