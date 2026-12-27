# Dependency notices

GearTern source and original interface illustrations are distributed under the [MIT license](LICENSE). The build embeds that notice in each standalone output. The server uses Node built-ins including SQLite. Supply Node separately under its own terms. The browser editions use platform APIs and system fonts. No third-party npm library, browser binary, font or image set is distributed as a runtime dependency.

These build and verification tools are installed separately by npm. Exact resolved versions, integrity values and optional platform binaries are listed in [package-lock.json](package-lock.json).

| Package | Locked version | License | Use |
| --- | --- | --- | --- |
| esbuild and matching @esbuild platform binary | 0.28.2 | MIT | Bundle TypeScript |
| typescript | 5.9.3 | Apache-2.0 | Static checking |
| @types/node | 22.20.8 | MIT | Node declarations |
| undici-types | 6.21.0 | MIT | Transitive declarations |
| prettier | 3.10.3 | MIT | Source formatting |
| playwright and playwright-core | 1.66.1 | Apache-2.0 | Browser tests and screenshots |
| @axe-core/playwright and axe-core | 4.14.1 | MPL-2.0 | Automated accessibility checks |

Consult the installed packages' license, notice and third-party notice files for their full terms. Chromium is installed separately for development and testing. Its upstream notices apply. The repository does not redistribute Chromium or the development toolchain.
