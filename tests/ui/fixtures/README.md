# Pinned upstream assets

`manifest.json` records the exact upstream URLs, SHA-256 digests and response types.
The extensionless files are unmodified upstream bytes, not stubs. The server verifies
all digests before listening, then rewrites module/stylesheet URLs in memory to its
own loopback origin. ECharts bytes remain unchanged so its HTML SRI still applies.

Includes CodeMirror and Lezer (MIT), ECharts (Apache-2.0), their transitive modules
(MIT), and IBM Plex fonts (SIL OFL-1.1). Upstream license headers are retained.

Run `pnpm --filter @gentle-science/ui-tests fixtures:download` to fetch the recorded
URLs again and reject changed content. Ordinary tests only read local bytes.
`--capture` is an authoring-only manifest refresh; review URL/version/digest changes
and regenerated aria baselines together. Never run capture in CI.
