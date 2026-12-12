# @aidr/extension

Chrome Manifest V3 new-tab page for [aidr.today](https://aidr.today). It is not a Cloudflare Worker or Pages app: do not add `wrangler.toml`. `manifest.json` in this folder is the extension root, so load this folder unpacked, not `dist/`. `build` validates the unpacked tree and emits no bundle.

Chrome does not auto-update unpacked installs, and it updates Web Store installs by itself, so never set `update_url` in the manifest. Unpacked installs compare `GET https://aidr.today/api/extension` and show a zip banner when newer. Store listing copy and the first-submit checklist are in [`STORE.md`](./STORE.md), and the privacy URL is `https://aidr.today/privacy`.

To point at a local API (`http://localhost:3014`), set **API base URL** in the extension settings and grant the optional host permission when Chrome asks. Previewing `newtab.html` as a web page cannot call `/api/feed`, which sends no CORS. Load unpacked can.

## Shared code

The extension has no bundler and the Web Store zip holds only this folder, so shared code is copied in, not imported across packages. Edit the source in `packages/ui/tokens.css` or `packages/libs/reader-view.js`, then run `pnpm --filter @aidr/ui sync-tokens` or `pnpm --filter @aidr/libs sync-extension`. The `@aidr/ui` and `@aidr/libs` tests fail when a copy drifts.
