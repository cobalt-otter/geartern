# Contributing to GearTern

Use synthetic equipment, booking titles, aliases and notes in every issue, test and screenshot. Never post a terminal link, a database or a real counter export. Describe a bug with the edition, Node and browser versions, time zone, equipment codes, time windows, expected result and a minimal sequence that reproduces it.

## Local setup

Use Node 22.18.0 or a newer 22.x, or Node 24.x, with npm. No global package installation is needed.

```sh
npm ci --ignore-scripts
npm exec --offline -- playwright install chromium
npm run verify
```

The Playwright CLI comes from the lockfile. It may download the matching browser on first use. Linux machines need Chromium's system libraries. Verification itself uses local files and temporary directories, Chromium and loopback. It does not require a server running against your personal data.

- `npm run typecheck` checks source and TypeScript tests.
- `npm run build` creates `dist/geartern.mjs`, `site/index.html` and `portable/geartern.html`. Rebuild after editing source before running tests individually.
- `npm test` runs the domain, build and local-server tests. `npm run browser` runs Chromium journeys, mobile and simplified Chinese coverage, download and restore checks, print-media checks and a targeted axe scan.
- `npm run format` applies the pinned formatter to source, scripts and tests.
- `node scripts/screenshots.mjs` captures the practice desk in Chromium with a fixed synthetic clock. Run it after building. Review the PNGs visually. Fonts and rasterization can vary by platform.
- `npm start` launches a persistent server. When experimenting, set `GEARTERN_DIR` to a dedicated new directory or open the portable demo.

## Changes

1. Reproduce the problem with a failing focused test. Keep scheduling decisions in `src/domain`, validate at replay and write boundaries, and exercise both adapters for operator-visible changes.
2. Keep English and Simplified Chinese text, scanner and manual paths, keyboard focus, narrow screens and print privacy in sync. The screen reader labels should identify the piece or reservation being acted on.
3. Pin new tools exactly and update the lockfile and notices. Keep generated builds, backup files and credentials out of version control. Avoid build timestamps and absolute paths. Document any schema changes and test migration with synthetic fixtures.
4. Run `npm run verify`. Report what you changed, coverage and remaining limitations. The read-only CI job also rebuilds and compares hashes. Publication is separate and covered by the [maintainer procedure](.github/RELEASING.md).

The automated accessibility check covers the main counter in Chromium. Please also review keyboard interaction, zoom and the dialogs relevant to your change. Browser emulation does not verify scanner hardware, real printers or every mobile browser.

Contributions are offered under the repository's [MIT license](LICENSE).
