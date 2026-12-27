# GearTern

**Can the next shoot still go out?** A camera came back, a microphone needs repair and a cable is missing. GearTern traces each piece into the next reservations, shows where the shortage matters and offers a replacement only when it fits the entire booking.

[Try the counter](https://cobalt-otter.github.io/geartern/) · [Offline demo](https://github.com/cobalt-otter/geartern/releases/latest/download/geartern.html) · [Local server](https://github.com/cobalt-otter/geartern/releases/latest/download/geartern.mjs) · [简体中文](README.zh-CN.md) · [Operator guide](docs/operations.md) · [Data format and design](docs/architecture.md) · [Contributing](CONTRIBUTING.md) · [MIT](LICENSE)

[![GearTern counter showing a synthetic photography club, one replacement and one unresolved cable](docs/counter.png)](https://cobalt-otter.github.io/geartern/)

GearTern 0.1.0 is for one trusted counter computer at a club, media lab or theatre. Both editions run the same TypeScript reservation and custody rules. No accounts, cloud service, camera access, analytics or runtime npm packages are required.

## Choose a desk

| I want to… | Open or run | What persists |
| --- | --- | --- |
| Try the photography club | Open `portable/geartern.html` in a modern browser | This tab's memory only. Reload to start over. |
| Staff a real counter | Run `node dist/geartern.mjs` with Node 22.18+ on the 22 line or Node 24 | A private local SQLite ledger. Starts empty. |
| Host the practice desk | Serve the contents of `site/` as static files over HTTPS | Same demo as the standalone HTML. Use synthetic data only. |

These paths are **build outputs**. If you have a standalone file, open the HTML directly or run `node geartern.mjs` in its folder. From a source checkout, build first.

```sh
npm ci --ignore-scripts
npm run build
npm start
```

Open the **private link** printed in the terminal on the same computer. Keep that terminal open and stop the server with Ctrl+C. After a browser reload, use the terminal link again. A new server process creates a new secret. Never share the link, include it in screenshots, or forward the port. Some Node versions print a built-in SQLite experimental warning.

The [counter kit](https://github.com/cobalt-otter/geartern/releases/latest/download/geartern-0.1.0-kit.zip) includes both standalone files, illustrated examples and the operating guide. Verify downloads against [SHA256SUMS.txt](https://github.com/cobalt-otter/geartern/releases/latest/download/SHA256SUMS.txt). Use only fictional data in the browser demo.

## Try the handoff

1. Open the portable demo. On **Harbor interviews**, choose **Return pieces**, type `BAT-01` and press Enter. Inspect the battery, leave **Ready** selected and choose **Record return**. Close the booking.
2. **Night market** still has two blockers. Choose **Swap** on `MIC-01`. Confirm `MIC-02`. The old microphone stays in repair and the reusable kit stays unchanged.
3. There is no spare XLR cable. In this exercise the crew finds `CBL-01` in a pocket. Choose **Review**. After inspection set **Ready**, then **Save condition**. The warning clears.
4. Open **Night market** in the queue. Choose **Jump to pickup** in the demo, then scan or tick `CAM-01`, `MIC-02`, `CBL-01` and `BAT-01`. **Check out all** becomes available once every piece is accounted for.
5. Open **Booking history**, print a minimal slip, or visit **Records** to download a CSV and backup. Reset and jump ahead *without* returning the battery to see how overdue custody changes the answer.

The server offers **Load example** only on a completely empty ledger. It writes ordinary persistent records. Use the portable file for practice. **Guide** and **中文** are always available in the header.

## Run the counter

- Register each physical piece once. Group interchangeable pieces under the same exact replacement group. Build reusable kits and reserve several kits and individual pieces together. Shared duplicates and time conflicts identify the affected code before submission.
- The counter previews the next seven hours for up to six pieces, prioritizing threatened bookings. **Check dates** covers every piece. A Ready condition alone does not promise an open time slot.
- Use a keyboard scanner that sends the asset code followed by Enter, or use the manual controls. Pickup is atomic. Each return can be processed on its own. A missing or damaged piece stays unavailable until deliberately cleared.
- Open **Bookings** to inspect, reschedule, swap or cancel a reservation. Missed holds remain visible. Issued and closed bookings preserve their history. To change the composition beyond an equivalent swap, explicitly cancel the hold and rebook.

## Care for the ledger

Data lives in `~/.geartern/geartern.sqlite` by default. Use a private, local, non-synced directory. A backup contains **unencrypted** aliases, notes and history. Export it regularly, protect it like the original and test recovery in a separate directory. CSV and slips omit project titles, aliases and notes. Keep equipment names free of personal data.

This edition assumes a trusted operator and OS account. It has no network sharing, staff roles, fees, notifications, automated archival or hardware integration beyond a keyboard input. Capacity is bounded at 20,000 changes, 50,000 booked piece lines and 4 MiB of compact JSON, with room reserved for outstanding returns and cancellations. Read [operations and recovery](docs/operations.md) before using real records.

## Verify from source

```sh
npm ci --ignore-scripts
npm exec --offline -- playwright install chromium
npm run verify
```

The Playwright command uses the locked local CLI and downloads its browser if absent. Verification type-checks, builds, exercises the domain and loopback server and runs headless Chromium checks with synthetic data. [Contributing](CONTRIBUTING.md) explains the test boundaries and screenshot recipe. See [dependency notices](THIRD_PARTY_NOTICES.md).
