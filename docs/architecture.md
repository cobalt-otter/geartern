# Design and v1 data contract

## One set of rules

`src/domain/desk.ts` has no clock, DOM, database or network dependency. The caller provides an instant. Each accepted command creates a new projection and an ordered event. Replay starts from an empty projection and uses the same validator and transitions. Asset codes index pieces. One-based booking and kit IDs follow creation order. An allocation index tracks unresolved piece claims. No serialized index, derived condition, loan phase or precomputed risk is trusted on import.

`src/web/state.ts` selects the adapter at build time. The practice adapter uses the same commands, sample builder and size checks entirely in memory. The local adapter sends an operation and revision to the server. The browser reconstructs the workstation from the validated journal. `scripts/build.mjs` builds two copies of the same standalone demo and embeds a local-only UI in the Node module. The generated HTML uses script and style hashes, system fonts and inline original SVG. The demo policy disables network connections. The server additionally blocks framing. There are no service workers, remote assets or tracking calls.

## Time, identity and availability

Instants are integer UTC milliseconds in the interval from 2000-01-01 inclusive to 2100-01-01 exclusive. Event times are nondecreasing. Use a correctly synchronized workstation clock. The server assigns event times. The memory demo can jump forward to practice pickup. Local date inputs use minute precision in the browser's system time zone. Nonexistent and ambiguous local times around daylight-saving transitions are rejected. A server restore refuses future event times, including time-shifted demo changes.

A reservation occupies `[start, end)`. Two claims overlap when `a.start < b.end && b.start < a.end`. A positive duration and a future due time are required. A start in the past allows immediate pickup. Each scheduled piece must be ready and free for the interval. An existing loan is forecast to return on time until its deadline. At the deadline, every unresolved issued line extends to infinity. A missed, unissued hold no longer blocks time. Returns release a line immediately. Service, missing, lost and retired states block all dates until an operator changes the state.

A kit snapshots its name and ordered codes at reservation time. The booking snapshots each piece's code, name and replacement group. Selecting the same code twice fails the whole request. A swap checks the original group against current inventory, excludes other lines of the booking and tests the complete interval again. It changes the assigned code and display name while preserving the original code, kit snapshot and event trail. An existing booking excludes only itself during rechecks. Overdue, partial, missed and at-risk states are derived on demand.

## Backup schema

A backup is compact UTF-8 JSON with **no BOM, formatting changes or trailing newline**. The envelope is emitted in this order.

| Field | Definition |
| --- | --- |
| `format` | Literal string `geartern` |
| `version` | Integer `1` |
| `events` | Ordered list of objects with exactly `at` and `command` |
| `sha256` | Lowercase SHA-256 hex digest of UTF-8 `JSON.stringify({format, version, events})` |

The reader verifies the envelope, exact compact reserialization, digest, clock, all fields, references, transitions and capacity. This detects accidental changes. Someone who can edit a file can recompute its digest. **Only restore files from trusted sources.** The backup omits server credentials, the workstation revision and the previous recovery snapshot.

Each command has a literal `type` and exactly the additional fields below. Arrays cannot contain duplicates. A code matches `[A-Z0-9][A-Z0-9._-]{0,31}` in full. Labels are trimmed, single-line text. Names and titles allow 80 UTF-16 code units, groups 40, aliases 60 and notes 400. Only aliases and notes can be empty.

| Type | Additional fields | Effect |
| --- | --- | --- |
| `piece`, `edit` | code, name, group | Add a ready item or edit its current metadata |
| `condition` | code, status | Change a piece outside custody to ready, service, missing, lost or retired |
| `kit` | id, name, codes | Use id 0 for creation or an existing kit ID to edit |
| `book` | title, alias, note, start, end, kits, codes | Expand kit IDs and loose codes, then reserve all together |
| `details` | id, title, alias, note | Update a pending reservation's metadata |
| `move` | id, start, end | Recheck and change the whole pending window |
| `cancel` | id | Release an unissued reservation |
| `swap` | id, from, to | Replace a single assigned code in an active hold |
| `out` | id, codes | Issue exactly the booked set within the window |
| `back` | id, code, status | Resolve one outstanding line with ready, service, missing or lost |

The v1 writer reserves one event and 128 bytes for each unresolved issued piece and each unissued, uncancelled booking. A full-sized return event needs at most 119 bytes including the comma. Journal and expanded-line limits are in the [operations guide](operations.md).

## Workstation boundary and recovery

The server opens a local SQLite database with full synchronous writes. Schema initialization is transactional and only applies to a newly created empty file. `PRAGMA user_version=1` identifies the first schema. Existing unversioned or newer files fail closed. There is no older released schema to migrate. Startup checks SQLite integrity, the main ledger and the optional recovery copy.

The strict `ledger` table has a single row with id 1, a nonnegative revision, the current backup text and nullable recovery text. A successful command increments the revision. Restore also copies the old backup to recovery in the same SQL statement. An update conditioned on the original revision is the commit point. Two tabs can validate concurrently, but only one can write that revision. A conflict returns HTTP 409. Restoring an older backup never resets the server revision.

GET / returns the static shell without ledger data. POST /api is the internal interface. It checks the exact loopback Host, Origin, fetch metadata when supplied, a random per-process bearer token and JSON media type. It accepts only bounded requests and validates the operation shape. Reads, revision checks and recovery downloads are protected too. Credentials are omitted from URL requests and cookies are unused by the API client. The startup fragment is removed from the page address and the token is kept in memory. This assumes a trusted local OS account, browser and terminal. There is no TLS, remote login, encryption at rest, independent audit trail or multi-tenant isolation.

History is replayed on updates and reads into a fresh browser projection. This keeps validation and restore behavior aligned at the cost of increasing work for large ledgers. The implementation targets modest, single-counter inventories. See [tests](../tests) for interval properties, malformed imports, restart, custody, privacy and concurrent writes.
