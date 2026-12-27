# Operating a GearTern counter

## Start and stop

Use a trusted local account with a private browser profile and disk encryption where available. Start `node dist/geartern.mjs` from a build, or `node geartern.mjs` from a standalone copy. Open the entire printed URL on this computer. The process binds only to `127.0.0.1`. A random free port is the default. Set `GEARTERN_PORT` to a specific available port if needed. Keep the terminal private. Stop the server with Ctrl+C, then close the tabs.

The browser removes the secret fragment from its address bar and retains the credential only in the open page. A new tab needs the full original link. Use the in-app **Refresh** button to reread the ledger. If the page is reloaded, open the terminal link again. Restarting invalidates earlier links. Never include a private link in an issue, shared log or bookmark.

The default directory is `~/.geartern`. Set `GEARTERN_DIR` to a dedicated local directory before launch to keep a second ledger. Its parent must already exist. On POSIX the server expects an owner-only directory and files, creates them as 0700 and 0600, and rejects symlinked final paths and multiply linked database files. Use private ACLs on Windows. The app cannot verify Windows ACLs, parent directories, network drives, other software running as the same user or the trustworthiness of browser extensions.

## The handoff

- Give each real item a unique code. Keep codes on the physical pieces. A replacement group is a promise by the operator that two pieces are interchangeable. Use the same spelling and case. Check physical compatibility, power, connectors and condition before confirming a swap.
- **Bookings → New booking** accepts kits, individual pieces or both. The preview identifies duplicates and conflicting reservations. Every piece must pass in one operation. A group may contain up to 64 distinct pieces. Kit edits affect future reservations only.
- **Counter → Check dates** checks all pieces at arbitrary dates. The seven-hour strip is a six-piece preview. A blue reservation can sit over an unavailable piece when a fault was discovered after the booking. The risk card names the affected reservation. A service hold has no predicted finish.
- A reservation holds the piece until pickup or its exclusive end. If the borrower misses the window, explicitly reschedule or cancel it. A late physical loan blocks later reservations indefinitely. To see details that have changed with time, reopen a booking. The server always rechecks the time and revision when writing.
- Open the reservation during its window. A keyboard scanner should type one code and Enter. Focus the scan field, or check each row manually. This builds a temporary checklist. Closing the window drops the checklist. **Check out all** records a single handoff. Leave any incomplete bag at the counter until the reservation is corrected.
- On return, scan a code or select its **Return** button. Inspect and confirm each result. Ready releases that piece immediately. In repair, Missing and Lost resolve the borrower's line while blocking further use. Other pieces can remain out. Check any later bookings shown before confirming.
- Recover or retire a piece in **Equipment → Open → Change condition**. After repair or recovery, inspect it and choose Ready explicitly. **Swap** changes a single reservation. It keeps the original code and the substitution in history. To correct an accidental return, record a hold on the piece immediately, reconcile physical custody and use a new booking if necessary. Earlier events cannot be edited away.

## Back up and restore

1. At the end of each shift and before upgrades, open **Records → Download backup**. Save the original JSON in a private, protected location separate from this computer. Keep multiple generations and verify you can recover. Browser Downloads permissions and cloud synchronization are outside GearTern.
2. For a restore drill, stop the running process and start the same build with a *new* `GEARTERN_DIR`. For example, in a POSIX shell use `GEARTERN_DIR="$HOME/.geartern-drill" node dist/geartern.mjs` with an unused directory name. Use a new private terminal link. Keep production data out of the public demo.
3. Open **Records → Choose backup**. Select a trusted file. Check the incoming counts against your expected ledger. Confirm **Replace ledger** only when you intend to replace every current record. The server revalidates and commits the replacement and pre-restore copy together. Restore never merges ledgers.
4. Inspect the counter, upcoming reservations, outstanding pieces and recent booking history. **Download previous ledger** retrieves the single most recent pre-restore copy. Save it *before* another restore. To roll back, import that downloaded copy through the same procedure. The memory demo has no rollback copy.
5. If a write fails or the connection drops, reconnect to the current server and check the affected booking before repeating it. On a stale revision, reload and re-enter your intended change against the latest ledger. Do not try to repair the JSON by hand.

If startup fails, stop all processes using the directory. Preserve the entire directory, including any SQLite journal files. Check ownership, permissions, free space and the Node version. A newer schema requires a compatible application. To resume with a known good backup, start in a different empty directory and follow the restore procedure. If no valid backup exists, keep the original files for specialist recovery. Do not discard a database or its sidecars to force a clean startup.

## Privacy, capacity and scope

The local API transfers records and its bearer credential only over workstation loopback. It uses no cookies, telemetry or external services. The demo uses tab memory. Downloads, printed pages, browser extensions and OS backups can outlive a session. Possession of the private link grants full access while the server runs. Use a lock screen whenever the desk is unattended. Avoid shared or synced terminal history.

Use short borrower references. Keep names and sensitive information out of titles, asset labels and kit names. No contact, identity document, payment or fee fields exist. Anyone operating the desk can reveal private details. Edits remain in the ledger, backups and possibly the previous recovery copy. Plan a retention policy before adoption. GearTern has no per-person erasure or access controls.

The UTF-8 CSV contains one row per booked piece with a booking ID, phase, UTC times, original and current codes, a piece name and a resolution. It quotes every field, doubles quotes and prefixes formula-like starts with an apostrophe. Import as text in a spreadsheet. Review asset names before sharing. The print button generates a minimal checklist without project or borrower fields. Check browser print headers and footers separately.

The compact ledger has a 4 MiB limit, up to 20,000 changes and up to 50,000 expanded booking lines. Capacity checks reserve space for each outstanding return and one cancellation per remaining hold. A new operation can therefore be refused before a displayed maximum. For a new season, stop taking reservations, settle open loans and resolve holds. Export and verify the final ledger, retain it privately, and start a separate empty directory. Re-enter the current stock and kits. There is no automatic rollover, cross-ledger conflict checking or bulk import. A full-history design favors a modest club over a large rental warehouse.
