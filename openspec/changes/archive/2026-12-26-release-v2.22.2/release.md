# Released in v2.22.2 (2026-12-26)

A patch release: the download engine moves to Downloader 7.1.1, which makes downloads to NFS folders on Linux much faster and makes Resume always clear a pause.

## What shipped

- **Engine 7.1.1** (`f21e7d1`): `Downloader` 7.1.0 → 7.1.1. No public API change; the app does not use the engine's
  `OpenRead()` or `ConcurrentStream`, and its Pause/Resume/Cancel calls needed no change.
- **Extension tests on CI** (`d5ed127`): the new `Extension Tests` workflow runs the browser extension's unit and
  Playwright tests on GitHub. The e2e stub servers now close leftover connections (`367b32e`), and the
  Mozilla version guard ignores the e2e folder, which is never packaged.
- **Release-date test** (`213993c`): it now loads the language pack first, so it no longer depends on test order.

## Coordinates

| | |
|---|---|
| tag | `v2.22.2` (on `main`, `6d7fb35`) |
| change | PR [#22](https://github.com/bezzad/Downloader.Desktop/pull/22), `develop` `213993c`; CI run 51910199014 green on all 6 jobs |
| release / Snap runs | 51911618886 / 51911618912, both success (the osx-arm64 build needed one re-run: GitHub had no free macOS runner, so `release.sh` timed out and was resumed) |
| Homebrew tap | 2.22.2, `bezzad/homebrew-tap` `887f149` |
| winget | PR [microsoft/winget-pkgs#517844](https://github.com/microsoft/winget-pkgs/pull/517844), awaiting a moderator |
| AUR | `downloader-bin` 2.22.2-1 (published by the CI job) |
| Snap | `latest/stable` 2.22.2 |
