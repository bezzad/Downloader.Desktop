# Released in v2.22.1 (2026-12-01)

A patch release: the Windows install script makes a Desktop shortcut, and the details window's connection strip no longer stays empty.

## What shipped

- **Desktop shortcut** (`28bb27a`): `scripts/install.ps1` only ever wrote the Start-menu `.lnk`, so a fresh
  install left nothing on the Desktop. It now writes both, finding the Desktop through
  `GetFolderPath("Desktop")` so OneDrive-redirected desktops work. Not yet confirmed on a Windows machine.
- **Details strip race** (`cce6100`): `DownloadDetailsViewModel` subscribed to the engine's chunk events from a
  posted UI job. A fast download could raise every chunk event and clear its chunks (the engine sets
  `Package.Chunks = null` on completion) before that job ran, leaving the strip empty. It showed up as a flaky
  `DetailsProgressTests.A_finished_download_shows_every_connection_complete` on macOS CI. It now subscribes
  right away under a lock; only seeding the part set is posted.

## Coordinates

| | |
|---|---|
| tag | `v2.22.1` (on `main`, `68fb9f3`) |
| fix commit | `cce6100`; CI run 46725647122 green on all 6 jobs |
| release / Snap runs | 46729042793 / 46729042987, both success (the APT Pages deploy needed one re-run: GitHub API error) |
| Homebrew tap | 2.22.1, `bezzad/homebrew-tap` `f6e5ace` |
| winget | PR [microsoft/winget-pkgs#494394](https://github.com/microsoft/winget-pkgs/pull/494394), awaiting a moderator |
| AUR | `downloader-bin` 2.22.1-1 (published by the CI job) |
| Snap | `latest/stable` 2.22.1 |
