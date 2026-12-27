/*
MIT License

Copyright (c) 2026 cobalt-otter

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

// src/server/main.ts
import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { homedir } from "node:os";
import { join as join2, resolve } from "node:path";

// src/domain/desk.ts
var conditions = ["ready", "service", "missing", "lost", "retired"];
function empty() {
  return {
    itemCount: 0,
    allocations: /* @__PURE__ */ new Map(),
    pieces: /* @__PURE__ */ new Map(),
    kits: [],
    loans: [],
    events: []
  };
}
var maxEvents = 2e4;
var maxGroup = 64;
var maxBytes = 4 * 1024 * 1024;
function check(ok, why = "invalid") {
  if (!ok) throw new Error(why);
}
function exact(v, keys) {
  check(v !== null && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype);
  const fields = keys.split(" ");
  check(Object.keys(v).length === fields.length && fields.every((k) => Object.hasOwn(v, k)));
}
function label(v, max = 80, optional = false) {
  check(
    typeof v === "string" && v.length <= max && (optional || v.length > 0) && v === v.trim() && !/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069\ud800-\udfff]/u.test(v)
  );
}
function identifier(v) {
  check(Number.isSafeInteger(v) && v > 0);
}
function asset(code) {
  check(typeof code === "string" && /^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(code), "code");
}
function distinct(list, validate) {
  check(Array.isArray(list) && list.length <= maxGroup, "size");
  list.forEach(validate);
  check(new Set(list).size === list.length, "duplicate");
}
function timestamp(n) {
  check(Number.isSafeInteger(n) && n >= 9466848e5 && n < 41024448e5, "clock");
}
function windowOf(c, at) {
  timestamp(c.start);
  timestamp(c.end);
  check(c.start < c.end && c.end > at, "window");
  return { start: c.start, end: c.end };
}
function details(c) {
  label(c.title);
  label(c.alias, 60, true);
  label(c.note, 400, true);
  return { title: c.title, alias: c.alias, note: c.note };
}
function piece(d, code) {
  asset(code);
  const p = d.pieces.get(code);
  check(p, "unknown");
  return p;
}
function identity(p) {
  return { code: p.code, name: p.name, group: p.group };
}
function claim(d, code, id, add) {
  const ids = new Set(d.allocations.get(code));
  if (add) ids.add(id);
  else ids.delete(id);
  if (ids.size) d.allocations.set(code, ids);
  else d.allocations.delete(code);
}
function claims(d, code) {
  return Array.from(d.allocations.get(code) ?? [], (id) => d.loans[id - 1]);
}
function availability(d, codes, start, end, at, exclude) {
  const issues = [];
  for (const code of codes) {
    const p = piece(d, code);
    if (p.status !== "ready") issues.push({ code, reason: p.status });
    for (const loan of claims(d, code)) {
      if (!loan.out && loan.end <= at) continue;
      const until = loan.out && at >= loan.end ? Infinity : loan.end;
      if (loan.id !== exclude && start < until && loan.start < end)
        issues.push({
          code,
          reason: loan.out ? at >= loan.end ? "late" : "out" : "held",
          id: loan.id
        });
    }
  }
  return issues;
}
function compatible(p, item, l) {
  return p.group === item.group && !l.items.some((i) => i.code === p.code);
}
function execute(d, c, at) {
  check(c && typeof c === "object");
  switch (c.type) {
    case "piece":
    case "edit": {
      exact(c, "type code name group");
      asset(c.code);
      label(c.name);
      label(c.group, 40);
      const existing = d.pieces.get(c.code);
      check(c.type === "edit" ? existing : !existing, c.type === "edit" ? "unknown" : "duplicate");
      d.pieces.set(c.code, { ...identity(c), status: existing?.status ?? "ready" });
      return;
    }
    case "condition": {
      exact(c, "type code status");
      const p = piece(d, c.code);
      check(conditions.includes(c.status) && p.status !== c.status);
      check(!claims(d, p.code).some((l2) => l2.out), "custody");
      d.pieces.set(p.code, { ...p, status: c.status });
      return;
    }
    case "kit": {
      exact(c, "type id name codes");
      label(c.name);
      distinct(c.codes, (x) => piece(d, x));
      check(c.codes.length, "size");
      const id = c.id === 0 ? d.kits.length + 1 : c.id;
      identifier(id);
      check(c.id === 0 || d.kits[id - 1]);
      check(
        !d.kits.some((k) => k.id !== id && k.name.toLowerCase() === c.name.toLowerCase()),
        "duplicate"
      );
      d.kits[id - 1] = { name: c.name, id, codes: [...c.codes] };
      return;
    }
    case "book": {
      exact(c, "type title alias note start end kits codes");
      const span = windowOf(c, at);
      distinct(c.kits, identifier);
      distinct(c.codes, asset);
      const kits = c.kits.map((id) => {
        const k = d.kits[id - 1];
        check(k, "unknown");
        return k;
      });
      const codes2 = [...kits.flatMap((k) => k.codes), ...c.codes];
      distinct(codes2, asset);
      check(codes2.length, "size");
      check(!availability(d, codes2, c.start, c.end, at).length, "collision");
      check(d.itemCount + codes2.length <= 5e4, "full");
      const items = codes2.map((code) => ({ ...identity(piece(d, code)), original: code }));
      d.loans.push({ id: d.loans.length + 1, ...details(c), ...span, kits, items });
      d.itemCount += codes2.length;
      codes2.forEach((code) => claim(d, code, d.loans.length, true));
      return;
    }
  }
  identifier(c.id);
  const l = d.loans[c.id - 1];
  check(l, "unknown");
  const codes = l.items.map((i) => i.code);
  const update = (delta) => {
    d.loans[c.id - 1] = { ...l, ...delta };
  };
  if (c.type === "back") {
    exact(c, "type id code status");
    const p = piece(d, c.code);
    check(l.out && l.items.some((i) => i.code === c.code && !i.back), "custody");
    check(["ready", "service", "missing", "lost"].includes(c.status));
    d.pieces.set(c.code, { ...p, status: c.status });
    claim(d, c.code, l.id, false);
    update({
      items: l.items.map((i) => i.code === c.code ? { ...i, back: { at, status: c.status } } : i)
    });
    return;
  }
  check(!l.cancelled && !l.out, "locked");
  switch (c.type) {
    case "details":
      exact(c, "type id title alias note");
      update(details(c));
      return;
    case "move": {
      exact(c, "type id start end");
      const span = windowOf(c, at);
      check(!availability(d, codes, c.start, c.end, at, l.id).length, "collision");
      update(span);
      return;
    }
    case "cancel":
      exact(c, "type id");
      codes.forEach((code) => claim(d, code, l.id, false));
      update({ cancelled: at });
      return;
    case "swap": {
      exact(c, "type id from to");
      const item = l.items.find((i) => i.code === c.from), p = piece(d, c.to);
      check(item && at < l.end && compatible(p, item, l), "incompatible");
      check(!availability(d, [p.code], l.start, l.end, at, l.id).length, "collision");
      claim(d, c.from, l.id, false);
      claim(d, c.to, l.id, true);
      update({
        items: l.items.map((i) => i === item ? { ...identity(p), original: item.original } : i)
      });
      return;
    }
    case "out":
      exact(c, "type id codes");
      check(l.start <= at && at < l.end, "window");
      distinct(c.codes, asset);
      check(
        codes.length === c.codes.length && codes.every((x) => c.codes.includes(x)),
        "incomplete"
      );
      check(!availability(d, codes, l.start, l.end, at, l.id).length, "collision");
      update({ out: at });
      return;
    default:
      throw new Error("invalid");
  }
}
function append(d, command, at) {
  timestamp(at);
  check(at >= (d.events.at(-1)?.at ?? 0), "clock");
  check(d.events.length < maxEvents, "full");
  execute(d, command, at);
  d.events.push({ at, command });
}
function apply(d, command, at) {
  const next = {
    itemCount: d.itemCount,
    allocations: new Map(d.allocations),
    pieces: new Map(d.pieces),
    kits: d.kits.slice(),
    loans: d.loans.slice(),
    events: d.events.slice()
  };
  append(next, structuredClone(command), at);
  return next;
}
function replay(events) {
  check(Array.isArray(events) && events.length <= maxEvents);
  const d = empty();
  for (const e of events) {
    exact(e, "at command");
    append(d, e.command, e.at);
  }
  return d;
}

// src/domain/files.ts
var encode = (text) => new TextEncoder().encode(text);
async function seal(events) {
  const payload = { format: "geartern", version: 1, events };
  const digest = await crypto.subtle.digest("SHA-256", encode(JSON.stringify(payload)));
  const sha256 = Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, "0")).join("");
  const text = JSON.stringify({ ...payload, sha256 });
  return text;
}
function capacity(d, text) {
  const reserved = d.loans.reduce(
    (n, l) => n + (l.cancelled ? 0 : l.out ? l.items.filter((i) => !i.back).length : 1),
    0
  );
  check(
    d.events.length + reserved <= maxEvents && encode(text).length + 128 * reserved <= maxBytes,
    "full"
  );
}
async function backup(d) {
  const text = await seal(d.events);
  capacity(d, text);
  return text;
}
async function readBackup(text, now = Infinity) {
  check(typeof text === "string" && encode(text).length <= maxBytes, "full");
  const data = JSON.parse(text);
  exact(data, "format version events sha256");
  check(data.format === "geartern" && data.version === 1 && Array.isArray(data.events));
  check(await seal(data.events) === text);
  check((data.events.at(-1)?.at ?? 0) <= now, "clock");
  const desk = replay(data.events);
  capacity(desk, text);
  return desk;
}

// src/domain/sample.ts
var minute = 6e4;
function sample(now) {
  const base = Math.floor(now / minute) * minute;
  let d = empty();
  const put = (command, offset = -240) => {
    d = apply(d, command, base + offset * minute);
  };
  for (const [code, name, group] of [
    ["CAM-01", "Mirrorless camera", "Camera"],
    ["MIC-01", "Shotgun microphone", "Shotgun"],
    ["CBL-01", "Coiled XLR cable", "XLR"],
    ["BAT-01", "Battery pack", "Power"],
    ["MIC-02", "Compact shotgun", "Shotgun"],
    ["CAM-02", "Studio camera", "Camera"],
    ["TRI-01", "Travel tripod", "Support"],
    ["LED-01", "Pocket light", "LED"],
    ["REC-01", "Stereo recorder", "Recorder"],
    ["LNS-01", "Portrait lens", "Glass"],
    ["TRI-02", "Studio tripod", "Support"],
    ["LED-02", "Panel light", "LED"]
  ])
    put({ type: "piece", name, group, code });
  const kits = [
    ["Field interview", "CAM-01", "MIC-01", "CBL-01", "BAT-01"],
    ["Street portraits", "CAM-02", "TRI-01", "LNS-01"],
    ["Tabletop light", "LED-01", "TRI-02"]
  ];
  for (const [name, ...codes] of kits) put({ type: "kit", id: 0, name, codes });
  function shoot(title, kit, start, end) {
    put({
      type: "book",
      title,
      kits: [kit],
      codes: [],
      alias: "",
      note: "",
      start: base + start * minute,
      end: base + end * minute
    });
  }
  shoot("Harbor interviews", 1, -180, 25);
  shoot("Night market", 1, 45, 225);
  shoot("Portrait walk", 2, -15, 100);
  shoot("Still life workshop", 3, 160, 285);
  put({ type: "out", id: 1, codes: kits[0].slice(1) }, -167);
  put({ type: "back", id: 1, code: "CAM-01", status: "ready" }, -12);
  put({ type: "back", id: 1, code: "MIC-01", status: "service" }, -8);
  put({ type: "back", id: 1, code: "CBL-01", status: "missing" }, -5);
  return d;
}

// src/server/store.ts
import { closeSync, lstatSync, mkdirSync, openSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
function inspect(path, directory = false) {
  let info;
  try {
    info = lstatSync(path);
  } catch (e) {
    if (e.code === "ENOENT") return false;
    throw e;
  }
  check(directory ? info.isDirectory() : info.isFile() && info.nlink === 1, "unsafe");
  if (process.getuid) check(info.uid === process.getuid() && (info.mode & 63) === 0, "unsafe");
  return true;
}
async function openStore(dir2) {
  const initial = await backup(empty());
  const path = join(dir2, "geartern.sqlite");
  if (!inspect(dir2, true)) mkdirSync(dir2, { mode: 448 });
  const fresh = !inspect(path);
  for (const suffix of ["-wal", "-shm", "-journal"])
    check(!inspect(path + suffix) || !fresh, "orphan");
  if (fresh) closeSync(openSync(path, "wx", 384));
  const db = new DatabaseSync(path);
  try {
    db.exec(
      "PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=2500; PRAGMA synchronous=FULL; BEGIN IMMEDIATE"
    );
    const version = db.prepare("PRAGMA user_version").get().user_version;
    if (version === 0) {
      check(fresh, "schema");
      check(!db.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get(), "schema");
      db.exec(`CREATE TABLE ledger (
    id INTEGER PRIMARY KEY CHECK(id=1),
    revision INTEGER NOT NULL CHECK(revision>=0),
    data TEXT NOT NULL, recovery TEXT
   ) STRICT; PRAGMA user_version=1`);
      db.prepare("INSERT INTO ledger VALUES(1,0,?,NULL)").run(initial);
    } else check(version === 1, "schema");
    db.exec("COMMIT");
    check(db.prepare("PRAGMA quick_check").get().quick_check === "ok", "corrupt");
    const select = db.prepare("SELECT revision,data,recovery FROM ledger WHERE id=1");
    const read = () => {
      const row2 = select.get();
      check(row2 && Number.isSafeInteger(row2.revision) && row2.revision >= 0, "corrupt");
      return row2;
    };
    const row = read();
    await readBackup(row.data);
    if (row.recovery !== null) await readBackup(row.recovery);
    const write = db.prepare(`UPDATE ledger SET
    recovery=CASE WHEN ? THEN data ELSE recovery END,
    data=?,revision=revision+1 WHERE id=1 AND revision=?`);
    const rev = db.prepare("SELECT revision FROM ledger WHERE id=1");
    return {
      read,
      revision: () => rev.get().revision,
      commit: (revision, data, restore) => check(write.run(Number(restore), data, revision).changes === 1, "stale"),
      close: () => db.close()
    };
  } catch (e) {
    db.close();
    throw e;
  }
}

// src/server/main.ts
var token = randomBytes(32).toString("hex");
var secret = Buffer.from("Bearer " + token);
var limit = maxBytes * 2 + 1024;
var port = Number(process.env.GEARTERN_PORT ?? 0);
var dir = resolve(process.env.GEARTERN_DIR ?? join2(homedir(), ".geartern"));
process.umask(63);
async function serve() {
  check(Number.isInteger(port) && port >= 0 && port <= 65535, "port");
  const db = await openStore(dir);
  let host = "";
  async function api(body) {
    const input = JSON.parse(body);
    check(input && typeof input === "object");
    if (input.op === "revision") {
      exact(input, "op");
      return { revision: db.revision() };
    }
    const { revision, data, recovery } = db.read();
    if (input.op === "read" || input.op === "recovery") {
      exact(input, "op");
      return {
        revision,
        data: input.op === "read" ? data : recovery,
        hasRecovery: recovery !== null
      };
    }
    check(Number.isSafeInteger(input.revision));
    check(input.revision === revision, "stale");
    const current = await readBackup(data);
    const now = Date.now();
    let next;
    switch (input.op) {
      case "write":
        exact(input, "op revision command");
        next = apply(current, input.command, now);
        break;
      case "restore":
        exact(input, "op revision data");
        next = await readBackup(input.data, now);
        break;
      case "seed":
        exact(input, "op revision");
        check(current.events.length === 0);
        next = sample(now);
        break;
      default:
        throw new Error("invalid");
    }
    const encoded = await backup(next);
    db.commit(revision, encoded, input.op === "restore");
    return {
      revision: revision + 1,
      data: encoded,
      hasRecovery: input.op === "restore" || recovery !== null
    };
  }
  async function handle(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'sha256-f+my4pxt/7eNUWPYfE7G/oQ033Muqko+jUms25YlrO4='; style-src 'sha256-UugR7SxhY4/rLYoByAhE9JqwkC4OvSigETztr/wx7Bk='; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    res.setHeader("Permissions-Policy", "camera=(), geolocation=(), microphone=()");
    function reply(status, data = null) {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    }
    const h = req.headers;
    if (h.host !== host || req.rawHeaders.filter((key, i) => i % 2 === 0 && key.toLowerCase() === "host").length !== 1)
      return reply(403);
    if (req.url === "/" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end('<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'sha256-f+my4pxt/7eNUWPYfE7G/oQ033Muqko+jUms25YlrO4=\'; style-src \'sha256-UugR7SxhY4/rLYoByAhE9JqwkC4OvSigETztr/wx7Bk=\'; img-src data:; connect-src \'self\'; base-uri \'none\'; form-action \'none\'; object-src \'none\'">\n<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer">\n<!--\nMIT License\n\nCopyright (c) 2026 cobalt-otter\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files (the "Software"), to deal\nin the Software without restriction, including without limitation the rights\nto use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\nfurnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.\n-->\n<title>GearTern \xB7 Equipment desk</title><link rel="icon" href="data:,"><style>:root {\n  --ink: #142f29;\n  --dim: #53665e;\n  --pine: #124739;\n  --deep: #102f29;\n  --accent: #d5f47a;\n  --paper: #f6f7f2;\n  --soft: #e7f2eb;\n  --rust: #9b421b;\n  --line: #dde4dc;\n  font-family:\n    -apple-system, BlinkMacSystemFont, \'Segoe UI\', \'PingFang SC\', \'Microsoft YaHei\', Arial,\n    sans-serif;\n  color: var(--ink);\n  background: var(--paper);\n  font-size: 15px;\n  line-height: 1.5;\n}\n* {\n  box-sizing: border-box;\n}\n[hidden] {\n  display: none !important;\n}\nbody,\nh1,\nh2,\nh3,\np {\n  margin: 0;\n}\nbody:has(dialog[open]) {\n  overflow: hidden;\n}\nbutton,\ninput,\nselect {\n  font: inherit;\n  color: inherit;\n}\nbutton,\n.actions,\n.line,\n.tools,\n.brand,\nnav,\n.queue-controls,\n.card-head,\n.card-bottom,\n.flag,\n.heading,\n.row,\n.tile,\n.direction,\n.shortage,\n.queue-row,\n.mast,\n.hero-time,\n.sheet-head,\n.option,\n.tick,\n.legend,\n.search {\n  display: flex;\n  align-items: center;\n  gap: 10px;\n}\nbutton {\n  appearance: none;\n  justify-content: center;\n  font-size: 0.92rem;\n  font-weight: 600;\n  line-height: 1.25;\n  background: white;\n  border: 1px solid #c6d4cb;\n  padding: 10px 15px;\n  border-radius: 9px;\n  cursor: pointer;\n  min-height: 40px;\n  transition:\n    background-color 0.15s,\n    border-color 0.15s;\n  gap: 7px;\n}\nbutton:hover {\n  background: #f4f8ee;\n  border-color: #659583;\n}\nbutton:disabled {\n  opacity: 0.5;\n  cursor: not-allowed;\n}\nbutton:active:not(:disabled) {\n  transform: translateY(1px);\n}\n:focus-visible {\n  outline: 3px solid #03937e;\n  outline-offset: 3px;\n}\nheader :focus-visible {\n  outline-color: var(--accent);\n}\n.solid {\n  background: var(--pine);\n  color: white;\n  border: 1px solid var(--pine);\n  padding: 12px 18px;\n}\n.solid:hover {\n  background: #23634e;\n}\n.soft {\n  background: var(--soft);\n  color: #185342;\n  border-color: transparent;\n}\n.soft:hover {\n  background: #d4e8d9;\n}\n.ghost,\n.plain {\n  color: var(--pine);\n  border: 0;\n  background: none;\n  padding: 8px 5px;\n}\n.ghost {\n  width: 40px;\n  padding: 8px;\n  flex-shrink: 0;\n}\n.ghost:hover,\n.plain:hover {\n  background: var(--soft);\n}\n.danger,\n.rust {\n  color: var(--rust);\n}\n.ico {\n  width: 18px;\n  height: 18px;\n  flex-shrink: 0;\n  display: inline-block;\n  vertical-align: middle;\n}\n.wrap {\n  width: min(1192px, 92%);\n  margin: auto;\n}\nheader {\n  background: var(--deep);\n  color: #fff;\n}\n.mast {\n  min-height: 74px;\n  gap: 5%;\n  justify-content: space-between;\n}\n.brand {\n  font-size: 1.62rem;\n  letter-spacing: -1px;\n  font-weight: 750;\n  gap: 6px;\n}\nnav {\n  gap: 4px;\n}\nnav button,\n.tools button {\n  color: #dee9e5;\n  min-height: 42px;\n  background: none;\n  border: 1px solid transparent;\n  padding: 10px 14px;\n}\nnav button:hover,\n.tools button:hover {\n  background: #245043;\n  border-color: transparent;\n}\nnav [aria-current] {\n  background: #305548;\n  color: white;\n  border-color: #477060;\n}\nnav [aria-current] .ico {\n  color: var(--accent);\n}\n.tools {\n  margin-left: auto;\n}\n.lang {\n  border-color: #537264 !important;\n  font-weight: 500;\n}\n.strip {\n  background: #e6eee4;\n  border-bottom: 1px solid #d6e2d6;\n  color: #365447;\n  font-size: 0.86rem;\n}\n.strip .line {\n  min-height: 42px;\n}\n.strip button {\n  font-size: inherit;\n  margin-left: auto;\n}\n.strip .ico {\n  width: 15px;\n}\n.dot {\n  background: #488364;\n  height: 8px;\n  width: 8px;\n  border-radius: 50%;\n}\nmain {\n  padding: 33px 0 16px;\n}\n.heading,\n.card-head,\n.card-bottom,\n.sheet-head {\n  justify-content: space-between;\n}\n.heading {\n  margin-bottom: 25px;\n}\nh1,\nh2,\nh3 {\n  font-weight: 680;\n  line-height: 1.2;\n  letter-spacing: -0.035em;\n  overflow-wrap: anywhere;\n}\nh1 {\n  font-size: clamp(2rem, 3vw, 2.5rem);\n}\nh2 {\n  font-size: 1.32rem;\n}\nh3 {\n  font-size: 1.1rem;\n}\n.sub,\n.muted,\nsmall,\nfooter,\n.files p {\n  color: var(--dim);\n}\n.sub {\n  margin-top: 7px;\n  font-size: 0.95rem;\n}\n.sub span {\n  margin: 0 3px;\n}\n.actions {\n  flex-wrap: wrap;\n}\n.actions .solid {\n  min-height: 44px;\n}\nsmall {\n  display: block;\n  font-size: 0.86rem;\n  font-weight: 400;\n}\nb,\ncode,\nsmall,\np,\n.option,\nli {\n  overflow-wrap: anywhere;\n}\ncode,\n.when,\n.ticks,\n.sub {\n  font-variant-numeric: tabular-nums;\n}\ncode {\n  font-size: 0.86rem;\n  font-weight: 550;\n  letter-spacing: 0.02em;\n  font-family: ui-monospace, \'SFMono-Regular\', Consolas, monospace;\n}\n.grid,\n.kit-grid {\n  display: grid;\n  grid-template-columns: minmax(0, 0.96fr) minmax(0, 1.14fr);\n  gap: 22px;\n  align-items: start;\n}\n.kit-grid {\n  grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr));\n}\n.stack {\n  display: grid;\n  gap: 16px;\n  min-width: 0;\n}\n.card {\n  background: white;\n  border: 1px solid var(--line);\n  border-radius: 18px;\n  box-shadow: 0 2px 4px #1c372407;\n  overflow: hidden;\n  min-width: 0;\n}\n.hero {\n  isolation: isolate;\n  color: white;\n  background: radial-gradient(ellipse at 95% 60%, #27564a, transparent 65%), #163d33;\n  position: relative;\n  padding: 23px 43% 24px 26px;\n  min-height: 177px;\n  overflow: hidden;\n}\n.hero:before {\n  content: \'\';\n  position: absolute;\n  inset: 0;\n  background-image: radial-gradient(#afd9b839 0.9px, transparent 1px);\n  background-size: 15px 15px;\n  mask-image: linear-gradient(90deg, transparent 32%, black);\n  z-index: -2;\n}\n.camera-art {\n  width: 46%;\n  position: absolute;\n  right: 1%;\n  top: 50%;\n  transform: translateY(-50%);\n  z-index: -1;\n}\n.hero h2 {\n  font-size: 1.92rem;\n  margin: 13px 0 4px;\n  letter-spacing: -0.035em;\n}\n.hero p {\n  color: #d6e7dd;\n  font-size: 0.91rem;\n}\n.hero-time {\n  font-size: 0.95rem;\n  font-weight: 550;\n  margin-top: 14px;\n  gap: 6px;\n}\n.hero-time .ico {\n  width: 16px;\n}\n.flag,\n.badge,\n.count {\n  font-size: 0.8rem;\n  font-weight: 650;\n  line-height: 1.35;\n  display: inline-flex;\n  align-items: center;\n  padding: 5px 10px;\n  border-radius: 8px;\n}\n.flag {\n  background: #ffd6a9;\n  color: #70330f;\n  gap: 5px;\n}\n.clearflag {\n  background: var(--accent);\n  color: var(--deep);\n}\n.flag .ico {\n  width: 15px;\n  height: 15px;\n}\n.clear > p {\n  padding: 25px;\n}\n.parts {\n  padding: 0 25px;\n}\n.shortage,\n.row,\n.queue-row {\n  gap: 15px;\n  min-height: 96px;\n  padding: 17px 0;\n}\n.shortage + .shortage,\n.row + .row,\n.queue-row + .queue-row,\n.card-bottom,\n.loan-items {\n  border-top: 1px solid var(--line);\n}\n.row {\n  padding: 15px 22px;\n  min-height: 74px;\n}\n.row .grow,\n.shortage .grow,\n.queue-row .grow {\n  display: grid;\n  gap: 2px;\n}\n.grow {\n  flex: 1;\n  min-width: 0;\n}\n.tile,\n.direction {\n  width: 44px;\n  height: 44px;\n  justify-content: center;\n  background: #f2f4ee;\n  border: 1px solid #e3e8de;\n  border-radius: 13px;\n  flex-shrink: 0;\n}\n.tile .ico {\n  width: 23px;\n  height: 23px;\n  stroke-width: 1.55;\n}\n.shortage button {\n  min-width: 88px;\n}\n.suggest {\n  color: var(--dim);\n  font-size: 0.84rem;\n}\n.suggest:has(svg) {\n  color: var(--pine);\n  font-weight: 550;\n}\n.suggest .ico {\n  margin-right: 5px;\n  width: 14px;\n}\n.card-bottom {\n  padding: 9px 24px;\n  background: #fbfcf9;\n  font-size: 0.92rem;\n}\n.card-bottom .plain,\n.card-head .plain {\n  flex-direction: row-reverse;\n  font-size: 0.9rem;\n}\n.card-head {\n  padding: 16px 24px;\n  border-bottom: 1px solid var(--line);\n}\n.count {\n  background: #eff3ec;\n  padding: 3px 8px;\n  vertical-align: middle;\n  margin-left: 5px;\n}\n.queue-row {\n  margin: 0 24px;\n  min-height: 101px;\n}\n.when {\n  width: 78px;\n  flex-shrink: 0;\n}\n.when b {\n  font-size: 1.11rem;\n}\n.when small {\n  font-size: 0.81rem;\n  margin-top: 1px;\n}\n.direction {\n  border-radius: 50%;\n  background: #e8f1f7;\n  border: 0;\n  color: #315f7c;\n  width: 36px;\n  height: 36px;\n}\n.direction.return {\n  background: #fff0d9;\n  color: #a04912;\n}\n.kicker {\n  font-size: 0.72rem;\n  font-weight: 600;\n  letter-spacing: 0.055em;\n  text-transform: uppercase;\n}\n.queue-controls {\n  flex-wrap: wrap;\n  justify-content: flex-end;\n  max-width: 130px;\n}\n.badge {\n  background: #edf0ee;\n  color: #465750;\n}\n.badge.held,\n.badge.out,\n.badge.partial {\n  background: #e7f1fa;\n  color: #225077;\n}\n.badge.late,\n.badge.missed,\n.badge.missing,\n.badge.service,\n.badge.lost,\n.badge.risk {\n  color: #90380e;\n  background: #fff0de;\n}\n.badge.ready {\n  color: #1e6648;\n  background: #e6f5ec;\n}\n.timeline {\n  margin-top: 22px;\n  padding-bottom: 18px;\n}\n.timeline .card-head {\n  border: 0;\n  padding-bottom: 9px;\n}\n.legend {\n  margin-left: auto;\n  margin-right: 15px;\n  gap: 20px;\n  color: var(--dim);\n  font-size: 0.86rem;\n}\n.legend span:before {\n  content: \'\';\n  display: inline-block;\n  width: 10px;\n  height: 10px;\n  border-radius: 3px;\n  background: #316451;\n  margin-right: 6px;\n}\n.legend span + span:before {\n  background: #aeccf0;\n}\n.ticks,\n.track {\n  display: grid;\n  grid-template-columns: 117px 1fr 108px;\n  align-items: center;\n  width: 100%;\n  padding: 0 25px;\n  gap: 12px;\n  text-align: left;\n}\n.ticks {\n  font-size: 0.82rem;\n  color: var(--dim);\n  margin: 8px 0;\n}\n.ticks div {\n  display: grid;\n  grid-template-columns: repeat(7, 1fr);\n}\n.track {\n  min-height: 35px;\n  border: 0;\n  border-radius: 0;\n}\n.track svg {\n  width: 100%;\n  height: 32px;\n  border-right: 1px solid var(--line);\n  background: linear-gradient(90deg, var(--line) 1px, transparent 1px);\n  background-size: calc(100% / 7) 100%;\n}\n.track .taken {\n  fill: #316451;\n}\n.track .reserve {\n  fill: #aeccf0;\n}\n.track span:last-child,\n.ticks span:last-child {\n  text-align: right;\n}\n.search {\n  background: white;\n  border-radius: 12px;\n  padding: 0 14px;\n  border: 1px solid var(--line);\n  margin-bottom: 15px;\n}\n.search input {\n  border: 0;\n  background: transparent;\n}\n.search:focus-within {\n  outline: 2px solid #03937e;\n}\n.search input:focus {\n  outline: none;\n}\n.kit,\n.files section,\n.welcome,\n.blank {\n  padding: 26px;\n}\n.kit,\n.welcome,\n.files section {\n  display: grid;\n  gap: 14px;\n  justify-items: start;\n}\n.files {\n  align-items: stretch;\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n}\n.files section {\n  display: flex;\n  flex-direction: column;\n  align-items: start;\n  gap: 18px;\n}\n.files label {\n  width: 100%;\n}\n.welcome {\n  justify-items: center;\n  text-align: center;\n  padding: 36px;\n}\n.welcome > div:first-child {\n  background: var(--deep);\n  position: relative;\n  isolation: isolate;\n  width: 190px;\n  height: 150px;\n  border-radius: 22px;\n}\n.welcome svg.camera-art {\n  width: 100%;\n}\nfooter {\n  font-size: 0.83rem;\n  padding: 16px 0 30px;\n}\nhr {\n  border: 0;\n  border-top: 1px solid var(--line);\n  width: 100%;\n}\ndialog {\n  color: var(--ink);\n  padding: 0;\n  border: 0;\n  border-radius: 20px;\n  width: min(600px, 94%);\n  max-height: 90dvh;\n  box-shadow: 0 22px 90px #06292040;\n  overscroll-behavior: contain;\n}\ndialog::backdrop {\n  background: #112c2680;\n  backdrop-filter: blur(3px);\n}\n.sheet-head {\n  position: sticky;\n  top: 0;\n  z-index: 1;\n  background: white;\n  border-bottom: 1px solid var(--line);\n  padding: 18px 24px;\n}\n.sheet-head small {\n  margin-top: 5px;\n}\n.sheet-body {\n  padding: 22px 24px 26px;\n}\n.sheet-body,\nform {\n  display: grid;\n  gap: 16px;\n  grid-template-columns: minmax(0, 1fr);\n}\n.sheet-body .row {\n  padding: 12px 0;\n}\nform > button {\n  justify-self: start;\n}\ninput,\nselect {\n  accent-color: var(--pine);\n  padding: 11px 12px;\n  border: 1px solid #bdcec4;\n  background: #fff;\n  border-radius: 9px;\n  font-size: 1rem;\n  font-weight: 450;\n  width: 100%;\n  min-width: 0;\n  min-height: 44px;\n}\nlabel,\nlegend,\nsummary {\n  font-weight: 600;\n  font-size: 0.94rem;\n}\nlabel {\n  display: grid;\n  gap: 6px;\n  min-width: 0;\n}\ninput[type=\'checkbox\'],\ninput[type=\'radio\'] {\n  min-height: 0;\n  width: 19px;\n  height: 19px;\n  flex-shrink: 0;\n  margin: 0;\n}\n.option,\n.tick,\nsummary {\n  cursor: pointer;\n  min-height: 40px;\n}\n.option {\n  padding: 9px 4px;\n  font-weight: 450;\n}\n.option + .option {\n  border-top: 1px solid var(--line);\n}\n.option:has(:checked) {\n  color: var(--pine);\n  background: #f0f6ec;\n}\nfieldset {\n  border: 1px solid var(--line);\n  border-radius: 12px;\n  padding: 10px 14px;\n  min-width: 0;\n  margin: 0;\n}\n.picks {\n  max-height: 230px;\n  overflow: auto;\n  padding: 0 4px;\n}\n.two,\n.scan {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n  gap: 12px;\n}\n.scan {\n  grid-template-columns: minmax(0, 1fr) auto;\n  align-items: end;\n}\ndetails {\n  border-block: 1px solid var(--line);\n  padding: 6px 0;\n}\ndetails[open] {\n  padding-bottom: 14px;\n}\nsummary {\n  line-height: 40px;\n  color: var(--pine);\n}\ndetails label + label {\n  margin: 12px 0;\n}\nol {\n  padding-left: 22px;\n  margin: 0;\n}\nli + li {\n  margin-top: 11px;\n}\n.impact,\n.warning,\n#fault:not(:empty),\n#sync:not(:empty) {\n  border-radius: 10px;\n  background: #eef5ee;\n  padding: 14px 16px;\n}\n.impact small {\n  margin-top: 5px;\n}\n.warning,\n#fault:not(:empty),\n#sync:not(:empty) {\n  background: #fff1de;\n  color: #86350c;\n  overflow-wrap: anywhere;\n}\n.warning + .warning {\n  margin-top: 6px;\n}\n#fault:empty {\n  display: none;\n}\n#fault {\n  scroll-margin-top: 120px;\n}\n#sync:not(:empty) {\n  border-radius: 0;\n  text-align: center;\n}\n#sync button,\n#fault button {\n  display: inline-flex;\n  margin: 4px 10px;\n}\n#notice:not(:empty) {\n  position: fixed;\n  bottom: 20px;\n  left: 50%;\n  transform: translateX(-50%);\n  background: var(--deep);\n  color: white;\n  padding: 12px 19px;\n  border-radius: 10px;\n  pointer-events: none;\n}\n#slip {\n  display: none;\n}\n@media (max-width: 1080px) {\n  .mast {\n    gap: 1%;\n  }\n  nav button,\n  .tools button {\n    padding: 9px;\n  }\n  .grid {\n    gap: 15px;\n    grid-template-columns: repeat(2, minmax(0, 1fr));\n  }\n  .queue-row {\n    margin: 0 16px;\n    gap: 10px;\n  }\n  .when {\n    width: 62px;\n  }\n  .queue .direction {\n    display: none;\n  }\n  .parts {\n    padding: 0 19px;\n  }\n  .hero {\n    padding-left: 20px;\n  }\n  .hero h2 {\n    font-size: 1.63rem;\n  }\n  .hero-time {\n    font-size: 0.88rem;\n  }\n  .shortage {\n    gap: 10px;\n  }\n}\n@media (max-width: 900px) {\n  .mast {\n    flex-wrap: wrap;\n    padding: 13px 0 8px;\n    row-gap: 9px;\n  }\n  nav {\n    order: 3;\n    width: 100%;\n    justify-content: space-between;\n  }\n  nav button {\n    flex: 1;\n  }\n  .grid {\n    grid-template-columns: minmax(0, 1fr);\n  }\n  .queue .direction {\n    display: flex;\n  }\n  .camera-art {\n    width: min(43%, 250px);\n  }\n  .hero {\n    padding-right: 42%;\n  }\n  .wrap {\n    width: min(93%, 760px);\n  }\n  .ticks,\n  .track {\n    grid-template-columns: 86px 1fr 91px;\n    padding: 0 16px;\n  }\n}\n@media (max-width: 620px) {\n  :root {\n    font-size: 14px;\n  }\n  .brand {\n    font-size: 1.42rem;\n  }\n  .brand svg {\n    width: 34px;\n  }\n  .tools {\n    gap: 6px;\n  }\n  .tools button {\n    min-height: 36px;\n  }\n  nav {\n    gap: 0;\n  }\n  nav button {\n    flex-direction: column;\n    padding: 6px 1px;\n    gap: 5px;\n    letter-spacing: -0.02em;\n    font-size: 0.79rem;\n    flex: auto;\n  }\n  nav button .ico {\n    width: 17px;\n    height: 17px;\n  }\n  .strip span:not(.dot) {\n    font-size: 0;\n  }\n  .strip span:not(.dot):after {\n    font-size: 0.8rem;\n    content: \'\xB7  Tab only\';\n  }\n  :lang(zh) .strip span:not(.dot):after {\n    content: \'\xB7 \u4EC5\u672C\u9875\';\n  }\n  .strip:has([data-act=\'reload\']) span:not(.dot):after {\n    content: none;\n  }\n  main {\n    padding-top: 23px;\n  }\n  .heading {\n    flex-wrap: wrap;\n    gap: 15px;\n    margin-bottom: 18px;\n  }\n  h1 {\n    font-size: 1.79rem;\n  }\n  .heading .sub {\n    font-size: 0.88rem;\n  }\n  .heading .solid {\n    font-size: 0.94rem;\n    padding: 9px 12px;\n  }\n  .hero {\n    padding: 19px 38% 18px 17px;\n    min-height: 153px;\n  }\n  .hero h2 {\n    font-size: 1.54rem;\n    margin-top: 11px;\n  }\n  .hero-time {\n    margin-top: 10px;\n    gap: 4px;\n  }\n  .camera-art {\n    right: -3%;\n    width: 43%;\n  }\n  .shortage .tile,\n  .row .tile {\n    display: none;\n  }\n  .parts {\n    padding: 0 16px;\n  }\n  .shortage,\n  .row,\n  .queue-row {\n    gap: 9px;\n    padding: 14px 0;\n  }\n  .row {\n    padding: 13px;\n  }\n  .shortage {\n    min-height: 90px;\n  }\n  .card-head,\n  .card-bottom {\n    padding: 10px 15px;\n  }\n  .card-head h2 {\n    font-size: 1.2rem;\n  }\n  .queue .direction {\n    display: none;\n  }\n  .queue-row {\n    min-height: 90px;\n  }\n  .queue-controls {\n    max-width: 92px;\n  }\n  .queue-controls button {\n    padding: 8px 9px;\n  }\n  .when {\n    width: 55px;\n  }\n  .timeline .card-head {\n    flex-wrap: wrap;\n  }\n  .legend {\n    order: 3;\n    width: 100%;\n  }\n  .track,\n  .ticks {\n    gap: 6px;\n    grid-template-columns: 69px 1fr 73px;\n    padding: 0 10px;\n  }\n  .ticks div {\n    font-size: 0.74rem;\n  }\n  .ticks div span:nth-child(even) {\n    visibility: hidden;\n  }\n  .ticks div span {\n    white-space: nowrap;\n    width: 0;\n  }\n  .ticks div span:last-child {\n    display: none;\n  }\n  .track .badge {\n    font-size: 0.72rem;\n    padding: 5px;\n  }\n  .track code {\n    font-size: 0.79rem;\n  }\n  .sheet-body,\n  .sheet-head,\n  .files section,\n  .kit {\n    padding: 16px;\n  }\n  .sheet-head h2 {\n    font-size: 1.2rem;\n  }\n  .two {\n    grid-template-columns: minmax(0, 1fr);\n  }\n  .option {\n    align-items: flex-start;\n  }\n  input,\n  select {\n    font-size: 16px;\n  }\n  .scan button {\n    padding-inline: 10px;\n  }\n  .sheet-body .row {\n    flex-wrap: wrap;\n  }\n  .row .ghost {\n    width: 32px;\n  }\n  .sheet-body .line {\n    flex-wrap: wrap;\n  }\n  .line {\n    gap: 6px;\n  }\n}\n@media print {\n  body > *:not(#slip) {\n    display: none !important;\n  }\n  body:has(dialog[open]) {\n    overflow: visible;\n  }\n  dialog::backdrop {\n    display: none;\n  }\n  #slip {\n    display: block;\n    color: black;\n    background: white;\n    font-size: 12pt;\n    padding: 10mm;\n  }\n  #slip p {\n    margin: 5mm 0;\n    break-inside: avoid;\n  }\n}\n\n#pickup-window:empty {\n  display: none;\n}\n#pickup-window:not(:empty) {\n  display: grid;\n  gap: 8px;\n}\n\n.swap-notice:empty {\n  display: none;\n}\n</style></head>\n<body><div id="app"></div><dialog id="sheet"></dialog><div id="notice" role="status"></div><noscript>Enable JavaScript to run GearTern. \u8BF7\u542F\u7528 JavaScript\u3002</noscript><script>"use strict";(()=>{var De=["ready","service","missing","lost","retired"];function ae(){return{itemCount:0,allocations:new Map,pieces:new Map,kits:[],loans:[],events:[]}}var re=2e4,At=64,Y=4*1024*1024;function d(e,t="invalid"){if(!e)throw new Error(t)}function S(e,t){d(e!==null&&typeof e=="object"&&Object.getPrototypeOf(e)===Object.prototype);let n=t.split(" ");d(Object.keys(e).length===n.length&&n.every(i=>Object.hasOwn(e,i)))}function Z(e,t=80,n=!1){d(typeof e=="string"&&e.length<=t&&(n||e.length>0)&&e===e.trim()&&!/[\\x00-\\x1f\\x7f-\\x9f\\u2028-\\u202e\\u2066-\\u2069\\ud800-\\udfff]/u.test(e))}function Ce(e){d(Number.isSafeInteger(e)&&e>0)}function W(e){d(typeof e=="string"&&/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(e),"code")}function _(e,t){d(Array.isArray(e)&&e.length<=At,"size"),e.forEach(t),d(new Set(e).size===e.length,"duplicate")}function Te(e){d(Number.isSafeInteger(e)&&e>=9466848e5&&e<41024448e5,"clock")}function et(e,t){return Te(e.start),Te(e.end),d(e.start<e.end&&e.end>t,"window"),{start:e.start,end:e.end}}function tt(e){return Z(e.title),Z(e.alias,60,!0),Z(e.note,400,!0),{title:e.title,alias:e.alias,note:e.note}}function V(e,t){W(t);let n=e.pieces.get(t);return d(n,"unknown"),n}function Ee(e){return{code:e.code,name:e.name,group:e.group}}function E(e,t){return e.cancelled?"cancelled":e.out?e.items.every(n=>n.back)?"closed":t>=e.end?"late":e.items.some(n=>n.back)?"partial":"out":t>=e.end?"missed":"held"}function J(e,t,n,i){let o=new Set(e.allocations.get(t));i?o.add(n):o.delete(n),o.size?e.allocations.set(t,o):e.allocations.delete(t)}function O(e,t){return Array.from(e.allocations.get(t)??[],n=>e.loans[n-1])}function C(e,t,n,i,o,a){let c=[];for(let l of t){let f=V(e,l);f.status!=="ready"&&c.push({code:l,reason:f.status});for(let h of O(e,l)){if(!h.out&&h.end<=o)continue;let p=h.out&&o>=h.end?1/0:h.end;h.id!==a&&n<p&&h.start<i&&c.push({code:l,reason:h.out?o>=h.end?"late":"out":"held",id:h.id})}}return c}function X(e,t){return e.loans.filter(n=>E(n,t)==="held").map(n=>({loan:n,issues:C(e,n.items.map(i=>i.code),n.start,n.end,t,n.id)})).filter(n=>n.issues.length).sort((n,i)=>n.loan.start-i.loan.start)}function nt(e,t,n){return e.group===t.group&&!n.items.some(i=>i.code===e.code)}function ce(e,t,n,i){let o=t.items.find(a=>a.code===n);return!o||E(t,i)!=="held"?[]:[...e.pieces.values()].filter(a=>nt(a,o,t)&&!C(e,[a.code],t.start,t.end,i,t.id).length)}function jt(e,t,n){switch(d(t&&typeof t=="object"),t.type){case"piece":case"edit":{S(t,"type code name group"),W(t.code),Z(t.name),Z(t.group,40);let c=e.pieces.get(t.code);d(t.type==="edit"?c:!c,t.type==="edit"?"unknown":"duplicate"),e.pieces.set(t.code,{...Ee(t),status:c?.status??"ready"});return}case"condition":{S(t,"type code status");let c=V(e,t.code);d(De.includes(t.status)&&c.status!==t.status),d(!O(e,c.code).some(l=>l.out),"custody"),e.pieces.set(c.code,{...c,status:t.status});return}case"kit":{S(t,"type id name codes"),Z(t.name),_(t.codes,l=>V(e,l)),d(t.codes.length,"size");let c=t.id===0?e.kits.length+1:t.id;Ce(c),d(t.id===0||e.kits[c-1]),d(!e.kits.some(l=>l.id!==c&&l.name.toLowerCase()===t.name.toLowerCase()),"duplicate"),e.kits[c-1]={name:t.name,id:c,codes:[...t.codes]};return}case"book":{S(t,"type title alias note start end kits codes");let c=et(t,n);_(t.kits,Ce),_(t.codes,W);let l=t.kits.map(p=>{let g=e.kits[p-1];return d(g,"unknown"),g}),f=[...l.flatMap(p=>p.codes),...t.codes];_(f,W),d(f.length,"size"),d(!C(e,f,t.start,t.end,n).length,"collision"),d(e.itemCount+f.length<=5e4,"full");let h=f.map(p=>({...Ee(V(e,p)),original:p}));e.loans.push({id:e.loans.length+1,...tt(t),...c,kits:l,items:h}),e.itemCount+=f.length,f.forEach(p=>J(e,p,e.loans.length,!0));return}}Ce(t.id);let i=e.loans[t.id-1];d(i,"unknown");let o=i.items.map(c=>c.code),a=c=>{e.loans[t.id-1]={...i,...c}};if(t.type==="back"){S(t,"type id code status");let c=V(e,t.code);d(i.out&&i.items.some(l=>l.code===t.code&&!l.back),"custody"),d(["ready","service","missing","lost"].includes(t.status)),e.pieces.set(t.code,{...c,status:t.status}),J(e,t.code,i.id,!1),a({items:i.items.map(l=>l.code===t.code?{...l,back:{at:n,status:t.status}}:l)});return}switch(d(!i.cancelled&&!i.out,"locked"),t.type){case"details":S(t,"type id title alias note"),a(tt(t));return;case"move":{S(t,"type id start end");let c=et(t,n);d(!C(e,o,t.start,t.end,n,i.id).length,"collision"),a(c);return}case"cancel":S(t,"type id"),o.forEach(c=>J(e,c,i.id,!1)),a({cancelled:n});return;case"swap":{S(t,"type id from to");let c=i.items.find(f=>f.code===t.from),l=V(e,t.to);d(c&&n<i.end&&nt(l,c,i),"incompatible"),d(!C(e,[l.code],i.start,i.end,n,i.id).length,"collision"),J(e,t.from,i.id,!1),J(e,t.to,i.id,!0),a({items:i.items.map(f=>f===c?{...Ee(l),original:c.original}:f)});return}case"out":S(t,"type id codes"),d(i.start<=n&&n<i.end,"window"),_(t.codes,W),d(o.length===t.codes.length&&o.every(c=>t.codes.includes(c)),"incomplete"),d(!C(e,o,i.start,i.end,n,i.id).length,"collision"),a({out:n});return;default:throw new Error("invalid")}}function It(e,t,n){Te(n),d(n>=(e.events.at(-1)?.at??0),"clock"),d(e.events.length<re,"full"),jt(e,t,n),e.events.push({at:n,command:t})}function st(e){d(Array.isArray(e)&&e.length<=re);let t=ae();for(let n of e)S(n,"at command"),It(t,n.command,n.at);return t}var Re=e=>new TextEncoder().encode(e);async function it(e){let t={format:"geartern",version:1,events:e},n=await crypto.subtle.digest("SHA-256",Re(JSON.stringify(t))),i=Array.from(new Uint8Array(n),a=>a.toString(16).padStart(2,"0")).join("");return JSON.stringify({...t,sha256:i})}function ot(e,t){let n=e.loans.reduce((i,o)=>i+(o.cancelled?0:o.out?o.items.filter(a=>!a.back).length:1),0);d(e.events.length+n<=re&&Re(t).length+128*n<=Y,"full")}async function at(e){let t=await it(e.events);return ot(e,t),t}async function de(e,t=1/0){d(typeof e=="string"&&Re(e).length<=Y,"full");let n=JSON.parse(e);S(n,"format version events sha256"),d(n.format==="geartern"&&n.version===1&&Array.isArray(n.events)),d(await it(n.events)===e),d((n.events.at(-1)?.at??0)<=t,"clock");let i=st(n.events);return ot(i,e),i}function Bt(e){let t=String(e);return/^[\\s\\p{Cf}]*[=+@\\-\uFF1D\uFF0B\uFF20\uFF0D]/u.test(t)&&(t="\'"+t),\'"\'+t.replaceAll(\'"\',\'""\')+\'"\'}var le=e=>e?new Date(e).toISOString():"";function rt(e,t){let n=[["booking","phase","start_utc","due_utc","code","item","original_code","out_utc","resolved_utc","resolution"]];for(let i of e.loans)for(let o of i.items)n.push([i.id,E(i,t),le(i.start),le(i.end),o.code,o.name,o.original,le(i.out),le(o.back?.at),o.back?.status??""]);return"\\uFEFF"+n.map(i=>i.map(Bt).join(",")).join(`\\r\n`)+`\\r\n`}var ct={counter:"M3 5h18v5H3zM3 14h7v6H3zM14 14h7v6h-7z",bookings:"M5 5h14a2 2 0 0 1 2 2v13H3V7a2 2 0 0 1 2-2M7 3v4m10-4v4M3 10h18M7 14h3m4 0h3",equipment:"M12 2 2.5 7v10l9.5 5 9.5-5V7zM3 7l9 5 9-5M12 12v10M7 5l9.5 5",kits:"M3 7h18v13H3zM8 7V4h8v3M3 12h18M8 11v3m8-3v3",records:"M6 3h9l4 4v14H5V3zM14 3v5h5M9 12h6m-6 4h5",reset:"M3 11a9 9 0 1 1 2 7M3 5v6h6",plus:"M12 4v16M4 12h16",close:"M5 5l14 14M5 19 19 5",clock:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",arrow:"M4 12h16m-6-6 6 6-6 6",swap:"M3 7h17l-4-4m4 14H3l4 4",back:"M19 5v8a3 3 0 0 1-3 3H4m5-5-5 5 5 5",out:"M5 18V9a2 2 0 0 1 2-2h13m-5-5 5 5-5 5",check:"M4 12l5 5L20 6",warn:"M10 4a2.3 2.3 0 0 1 4 0l8 14q1 2-2 2H4q-3 0-2-2zM12 9v4m0 3v.1",guide:"M3 5q5-2 9 1 4-3 9-1v14q-4-2-9 1-4-3-9-1zM12 6v14",search:"M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6",mic:"M8 6a4 4 0 0 1 8 0v5a4 4 0 0 1-8 0zM5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8",cable:"M5 8v6a5 5 0 0 0 10 0v-4a3 3 0 0 1 6 0v3M3 4h4v4H3zM4 2v2M6 2v2M19 13h4v4h-4zM20 17v2m2-2v2",camera:"M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0",battery:"M7 5h10v16H7zM10 2h4M8 15h8",print:"M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6z",down:"M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",edit:"m4 15 12-12 5 5-12 12-6 1zM13 6l5 5",list:"M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1",scan:"M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5m4-8v8m4-8v8m3-8v8m3-8v8"},D=e=>`<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${ct[e]??ct.equipment}"/></svg>`,lt=\'<svg viewBox="0 0 46 38" aria-hidden="true" width="41" height="36"><path d="M1 19 22 13 39 1 30 16 45 12 35 20 24 22 9 36 15 23 5 26 10 21Z" fill="#dafa74"/><path d="M1 2 22 13 15 17Z" fill="#fff"/><path d="M24 22 35 20 29 24Z" fill="#fff"/></svg>\',ue=`<svg class="camera-art" viewBox="0 0 250 176" fill="none" aria-hidden="true">\n<g stroke="#89ad96" opacity=".62"><ellipse rx="119" ry="49" transform="translate(134 93) rotate(-28)" stroke-dasharray="4 5"/><path d="M40 56h8m-4-4v8m149-34h16m-8-8v16M78 148h10m-5-5v10"/></g>\n<g transform="translate(49 26) rotate(-11 83 57)" stroke="#cdf490" stroke-width="1.8" stroke-linejoin="round">\n<path d="M12 46 41 27l24-1 11-13h42l6 10h33l10 10v66l-22 15H17Z" fill="#53806b"/>\n<path d="M15 44h42l9-16h42l8 13h28v72H15Z" fill="#1e493e"/>\n<path d="M16 59h128m-61-31 15-15m10 15 10-15m-4 27 17-15m13 16 18-13M144 58l22-13M31 31h19v8H31z" />\n<rect x="10" y="45" width="31" height="70" rx="7" fill="#375f4b"/><rect x="16" y="50" width="17" height="7" rx="3" fill="#dbfc82"/>\n<path d="M18 68v36m6-36v36m6-36v36m6-36v36" opacity=".55"/>\n<circle cx="94" cy="81" r="38" fill="#628c68"/><circle cx="85" cy="85" r="38" fill="#12392f"/><circle cx="85" cy="85" r="33" stroke-dasharray="1 3" stroke-width="4"/><circle cx="85" cy="85" r="27" fill="#416f5b"/>\n<circle cx="85" cy="85" r="18" fill="#12392f"/><circle cx="80" cy="79" r="6" fill="#dcf887"/><path d="M92 94a12 12 0 0 0 5-11M79 36h19m22 14h14"/>\n</g>\n<path d="M44 95q1 12 12 12-11 1-12 13-1-12-12-13 11 0 12-12M221 109q1 8 8 8-7 1-8 9-1-8-8-9 7 0 8-8" fill="#e7fc9d"/></svg>`;var y=!1,r={zh:!1,page:"counter",offset:0,desk:ae(),revision:0,recovery:!1,stale:!1,busy:!1},v=()=>Date.now()+r.offset,s=(e,t)=>r.zh?t:e,ee=Intl.DateTimeFormat().resolvedOptions().timeZone,K=e=>new Date(e).toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"}),N=(e,t)=>new Date(e).getFullYear()!==new Date(t).getFullYear();function me(e,t=!1,n=!1){return new Date(e).toLocaleDateString(s("en-US","zh-CN"),{month:"short",day:"numeric",year:t||n||N(e,v())?"numeric":void 0,weekday:t?"short":void 0})}var z=(e,t=!1)=>me(e,!1,t)+" \\xB7 "+K(e);function R(e,t,n=!1){let i=n||N(e,t),o=new Date(e).toDateString()===new Date(t).toDateString();return z(e,i)+" \\u2013 "+(o?K(t):z(t,i))}function Q(e){return new Date(e-new Date(e).getTimezoneOffset()*6e4).toISOString().slice(0,16)}function He(e){let t=new Date(e).getTime();d(Number.isFinite(t)&&Q(t)===e,"clock");let n=(new Date(t+864e5).getTimezoneOffset()-new Date(t).getTimezoneOffset())*6e4;return d(n<=0||Q(t+n)!==e,"clock"),t}var pe="";function dt(){let e=location.hash.slice(1);return location.hash&&history.replaceState(null,"",location.pathname),e}async function ut(e){return pe&&pe===e?!1:(await te(await I("read",{},e)),pe=e,!0)}async function I(e,t={},n=pe){d(/^[0-9a-f]{64}$/.test(n),"access");let i=await fetch("/api",{method:"POST",credentials:"omit",redirect:"error",cache:"no-store",headers:{"Content-Type":"application/json",Authorization:"Bearer "+n},body:JSON.stringify({op:e,...t})});if(i.status===403)throw Error("access");if(i.status===409)throw r.stale=!0,Error("stale");let o=await i.json();if(!i.ok)throw Error(o?.error??"invalid");return o}async function te(e){r.desk=await de(e.data),r.revision=e.revision,r.recovery=e.hasRecovery,r.stale=!1}async function qe(){await te(await I("read"))}async function pt(e){d(!r.stale,"stale"),await te(await I("write",{revision:r.revision,command:e}))}async function mt(e){await te(await I("restore",{revision:r.revision,data:e}))}async function ft(){await te(await I("seed",{revision:r.revision}))}var k=document.querySelector("#sheet"),F=document.querySelector("#app"),m=e=>String(e).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll(\'"\',"&quot;").replaceAll("\'","&#39;");function u(e,t,n="",i="",o=""){return`<button type="button" class="${n}" data-act="${e}" ${o?\'aria-label="\'+m(o)+\'"\':""}>${i?D(i):""}${m(t)}</button>`}var q=e=>`<button class="solid" type="submit">${e}</button>`,H=e=>"#"+String(e.id).padStart(3,"0");function w(e){return{ready:s("Ready","\\u53EF\\u7528"),service:s("In repair","\\u7EF4\\u4FEE\\u4E2D"),retired:s("Retired","\\u5DF2\\u9000\\u5F79"),lost:s("Lost","\\u786E\\u8BA4\\u4E22\\u5931"),missing:s("Missing","\\u5F85\\u627E\\u56DE"),held:s("Reserved","\\u5DF2\\u9884\\u7EA6"),out:s("Checked out","\\u5DF2\\u501F\\u51FA"),late:s("Overdue","\\u5DF2\\u903E\\u671F"),partial:s("Partial return","\\u90E8\\u5206\\u5F52\\u8FD8"),closed:s("Closed","\\u5DF2\\u7ED3\\u6E05"),missed:s("Missed pickup","\\u672A\\u53D6\\u4EF6"),cancelled:s("Cancelled","\\u5DF2\\u53D6\\u6D88"),risk:s("At risk","\\u6709\\u98CE\\u9669")}[e]??e}var $=e=>`<span class="badge ${e}">${w(e)}</span>`,ne=e=>`<p class="muted blank">${m(e)}</p>`,se=e=>D({MIC:"mic",CBL:"cable",BAT:"battery",CAM:"camera"}[e.split("-")[0]]??"equipment");function G(e){return e.map(t=>{let n=t.id?r.desk.loans[t.id-1]:null;return`<div class="warning"><b>${m(t.code)}</b> \\xB7 ${w(t.reason)} ${n?m(H(n)+" "+n.title+" \\xB7 "+R(n.start,n.end)):""}</div>`}).join("")}function ze(e,t=!1){return`<label>${s("Condition","\\u8BBE\\u5907\\u72B6\\u6001")}<select name="status">${De.filter(n=>!t||n!=="retired").map(n=>`<option value="${n}" ${n===e.status?"selected":""}>${w(n)}</option>`).join("")}</select></label>`}function fe(e=!1){let t=e?s("Scan asset code","\\u626B\\u63CF\\u8D44\\u4EA7\\u7F16\\u53F7"):s("Asset code","\\u8D44\\u4EA7\\u7F16\\u53F7"),n=e?`autofocus placeholder="${s("Type or scan, then Enter","\\u8F93\\u5165\\u6216\\u626B\\u63CF\\u540E\\u6309\\u56DE\\u8F66")}"`:"";return`<label>${t}<input name="code" ${n} autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" required></label>`}function B(e,t,n="",i=80,o=!0,a="text"){return`<label>${e}<input type="${a}" name="${t}" value="${m(n)}" maxlength="${i}" ${o?"required":""} autocomplete="off"></label>`}function P(e,t){let n=document.createElement("template");if(n.innerHTML=t,e.innerHTML===n.innerHTML)return;let i=document.activeElement,o=i instanceof HTMLButtonElement&&e.contains(i)?i:null,a=o?.closest("[data-zone]")?.dataset.zone;if(e.replaceChildren(n.content),!o)return;let c=Array.from(e.querySelectorAll("button")).filter(p=>p.dataset.act===o.dataset.act&&p.closest("[data-zone]")?.dataset.zone===a),l=c.find(p=>p.getAttribute("aria-label")===o.getAttribute("aria-label")),f=e.closest("dialog")??e;(l??c[0]??f.querySelector("button"))?.focus({preventScroll:!0})}function M(e,t,n=""){k.setAttribute("aria-label",e),k.innerHTML=`<div class="sheet-head"><div><h2>${m(e)}</h2>${n?`<small>${m(n)}</small>`:""}</div>${u("close","","ghost","close",s("Close","\\u5173\\u95ED"))}</div>\n <div class="sheet-body"><div role="alert" id="fault"></div>${t}</div>`,k.open||k.showModal(),k.scrollTop=0,(k.querySelector("[autofocus]")??k.querySelector(".sheet-head button"))?.focus({preventScroll:!0})}function Ae(e){let t=document.getElementById("notice");t.textContent=e,window.clearTimeout(ht),ht=window.setTimeout(()=>{t.textContent=""},3600)}var ht=0;function ie(e){return{stale:s("The ledger changed in another tab. Reload before continuing.","\\u53E6\\u4E00\\u6807\\u7B7E\\u9875\\u5DF2\\u66F4\\u65B0\\u8BB0\\u5F55\\uFF0C\\u8BF7\\u91CD\\u65B0\\u8F7D\\u5165\\u3002"),access:s("Open the current private link shown in your server terminal.","\\u8BF7\\u6253\\u5F00\\u670D\\u52A1\\u5668\\u7EC8\\u7AEF\\u663E\\u793A\\u7684\\u6700\\u65B0\\u79C1\\u5BC6\\u94FE\\u63A5\\u3002"),window:s("Check your pickup and due times. The due time must be in the future.","\\u8BF7\\u68C0\\u67E5\\u53D6\\u8FD8\\u65F6\\u95F4\\u3002\\u5E94\\u8FD8\\u65F6\\u95F4\\u987B\\u5728\\u672A\\u6765\\u3002"),collision:s("A requested piece is unavailable. Check the dates and conflicts.","\\u6240\\u9009\\u65F6\\u6BB5\\u6709\\u8BBE\\u5907\\u51B2\\u7A81\\uFF0C\\u8BF7\\u68C0\\u67E5\\u65F6\\u95F4\\u548C\\u8BBE\\u5907\\u3002"),duplicate:s("Duplicate code, kit name or overlapping selection.","\\u7F16\\u53F7\\u3001\\u5957\\u4EF6\\u540D\\u79F0\\u6216\\u9009\\u62E9\\u7684\\u8BBE\\u5907\\u91CD\\u590D\\u3002"),code:s("Use 1\\u201332 ASCII characters without spaces. Start with a letter or digit, then use letters, digits, dots, underscores or hyphens.","\\u7F16\\u53F7\\u4E3A 1\\u201332 \\u4F4D\\u534A\\u89D2\\u82F1\\u6587\\u5B57\\u6BCD\\u6216\\u6570\\u5B57\\uFF0C\\u4E0D\\u542B\\u7A7A\\u683C\\u3002\\u9996\\u4F4D\\u540E\\u8FD8\\u53EF\\u7528\\u70B9\\u53F7\\u3001\\u4E0B\\u5212\\u7EBF\\u6216\\u77ED\\u6A2A\\u7EBF\\u3002"),size:s("Select 1\\u201364 distinct pieces.","\\u8BF7\\u9009\\u62E9 1\\u201364 \\u4EF6\\u4E0D\\u540C\\u7684\\u8BBE\\u5907\\u3002"),clock:s("Check the clock. Use an unambiguous local time in 2000\\u20132099, after the last change.","\\u8BF7\\u6838\\u5BF9\\u65F6\\u949F\\uFF0C\\u65F6\\u95F4\\u5E94\\u5728 2000\\u20132099 \\u5E74\\u4E4B\\u95F4\\uFF0C\\u665A\\u4E8E\\u4E0A\\u6B21\\u53D8\\u66F4\\uFF0C\\u5E76\\u907F\\u5F00\\u590F\\u4EE4\\u65F6\\u6B67\\u4E49\\u3002"),scan:s("That piece is already scanned, resolved or outside this booking.","\\u8BBE\\u5907\\u5DF2\\u626B\\u63CF\\u3001\\u5DF2\\u5904\\u7406\\u6216\\u4E0D\\u5C5E\\u4E8E\\u672C\\u9884\\u7EA6\\u3002"),invalid:s("Invalid data. Check the fields or use an unmodified GearTern v1 backup.","\\u6570\\u636E\\u6709\\u8BEF\\u3002\\u8BF7\\u68C0\\u67E5\\u586B\\u5199\\u7684\\u5B57\\u6BB5\\u6216\\u4F7F\\u7528\\u672A\\u7ECF\\u4FEE\\u6539\\u7684 GearTern v1 \\u5907\\u4EFD\\u3002"),oversizedBackup:s("This backup file exceeds the 4 MiB upload limit. The current ledger is unchanged.","\\u5907\\u4EFD\\u6587\\u4EF6\\u8D85\\u8FC7 4 MiB \\u4E0A\\u4F20\\u4E0A\\u9650\\u3002\\u5F53\\u524D\\u8BB0\\u5F55\\u672A\\u66F4\\u6539\\u3002"),full:s("Ledger limit reached. Export a backup and review the limits before proceeding.","\\u8BB0\\u5F55\\u5DF2\\u8FBE\\u4E0A\\u9650\\uFF0C\\u8BF7\\u5BFC\\u51FA\\u5907\\u4EFD\\u5E76\\u67E5\\u770B\\u5BB9\\u91CF\\u8BF4\\u660E\\u3002")}[e instanceof Error?e.message:""]??s("Could not confirm the change. Reopen the private link and check the ledger before retrying.","\\u65E0\\u6CD5\\u786E\\u8BA4\\u53D8\\u66F4\\u3002\\u8BF7\\u91CD\\u65B0\\u6253\\u5F00\\u79C1\\u5BC6\\u94FE\\u63A5\\uFF0C\\u6838\\u5B9E\\u8BB0\\u5F55\\u540E\\u518D\\u8BD5\\u3002")}function je(e){let t=ie(e);k.open||M(s("Check the desk","\\u8BF7\\u68C0\\u67E5\\u5DE5\\u4F5C\\u53F0"),"");let n=document.getElementById("fault");n.innerHTML=m(t)+(r.stale?u("reload",s("Reload ledger","\\u91CD\\u65B0\\u8F7D\\u5165"),"solid"):""),n.scrollIntoView({block:"nearest"})}var x=new Set;function T(e){let t=r.desk.loans[e-1];return d(t),t}function Ot(e){let t=0,n=r.desk.events.map(({at:i,command:o})=>{let a="";if(o.type==="book")++t===e.id&&(a=s("Reserved","\\u9884\\u7EA6")+" \\xB7 "+R(o.start,o.end)+" \\xB7 "+e.items.map(c=>c.original).join(", "));else if("id"in o&&o.id===e.id)switch(o.type){case"swap":a=o.from+" \\u2192 "+o.to;break;case"move":a=s("Rescheduled","\\u6539\\u671F")+" \\xB7 "+R(o.start,o.end);break;case"details":a=s("Booking details edited","\\u9884\\u7EA6\\u4FE1\\u606F\\u5DF2\\u4FEE\\u6539");break;case"cancel":a=w("cancelled");break;case"out":a=w("out")+" \\xB7 "+o.codes.join(", ");break;case"back":a=o.code+" \\xB7 "+(o.status==="ready"?s("Returned","\\u5DF2\\u5F52\\u8FD8"):w(o.status));break}return a?`<li><small>${z(i)}</small>${m(a)}</li>`:""}).join("");return`<details><summary>${s("Booking history","\\u9884\\u7EA6\\u5386\\u53F2")}</summary><ol>${n}</ol></details>`}function he(e,t){let n=O(r.desk,e).filter(i=>i.id!==t&&!i.out&&i.end>v());return n.length?`<section class="impact"><b>${s("Reservations using this piece","\\u4F7F\\u7528\\u6B64\\u8BBE\\u5907\\u7684\\u9884\\u7EA6")}</b>${n.map(i=>`<small>${H(i)} \\xB7 ${m(i.title)} \\xB7 ${R(i.start,i.end)}</small>`).join("")}</section>`:""}function Pt(e){return`<form data-form="scan" class="scan">${fe(!0)}${q(e?s("Find","\\u67E5\\u627E"):s("Check","\\u6838\\u5BF9"))}</form>`}function gt(e,t){let n=E(e,t),i=e.id,o=n==="held"?C(r.desk,e.items.map(h=>h.code),e.start,e.end,t,i):[],a=n==="held"&&t>=e.start&&o.length===0,l=n==="held"&&t<e.start?`<div class="impact">${s("Pickup opens","\\u53EF\\u53D6\\u4EF6\\u65F6\\u95F4")} \\xB7 ${z(e.start,N(e.start,e.end))} ${y?u("jump:"+i,s("Jump to pickup","\\u8DF3\\u5230\\u53D6\\u4EF6\\u65F6\\u95F4"),"plain","clock"):""}</div>`:"",f=o.length?`<p>${s("Resolve these conflicts before pickup.","\\u53D6\\u4EF6\\u524D\\u8BF7\\u5904\\u7406\\u4EE5\\u4E0B\\u51B2\\u7A81\\u3002")}</p>${G(o)}`:"";return{state:n,pickup:a,notice:l+f}}function Ie(e){let t=k.querySelector("[data-custody]");t&&P(t,$(T(Number(t.dataset.custody)).end<=e?"late":"out"));let n=k.querySelector(\'form[data-form^="swap:"]\');n&&Nt(n,e);let i=k.querySelector("[data-loan]");if(!i)return;let o=T(Number(i.dataset.loan)),{state:a,pickup:c,notice:l}=gt(o,e),f=i.querySelector(".badge");f.classList.contains(a)||(f.outerHTML=$(a));let h=k.querySelector("#pickup-window"),p=k.querySelector(".scan"),g=c&&!p?u("loan:"+o.id,s("Start pickup","\\u5F00\\u59CB\\u53D6\\u4EF6"),"solid"):l;if(P(h,g),!o.out){let L=k.querySelector(\'[data-act^="out:"]\');L&&(L.disabled=!c||x.size!==o.items.length);for(let b of k.querySelectorAll(".scan input, .scan button, [name=stage]"))b.disabled=!c;for(let b of k.querySelectorAll(\'[data-act^="swap:"]\'))b.disabled=a!=="held"}}function ge(e){let t=T(e),{state:n,pickup:i,notice:o}=gt(t,v()),a=!!t.out&&n!=="closed",c=n==="held"||n==="missed",l=t.items.map(p=>{let g=p.code,L=u("swap:"+e+":"+g,i?"":s("Swap","\\u66FF\\u6362"),i?"ghost":"","swap",s("Swap ","\\u66FF\\u6362 ")+g),b=p.back?$(p.back.status):a?u("back:"+e+":"+g,s("Return","\\u5F52\\u8FD8"),"","",s("Return ","\\u5F52\\u8FD8 ")+g):i?L+`<label class="tick"><input type="checkbox" name="stage" aria-label="${s("Checked ","\\u5DF2\\u6838\\u5BF9 ")+g}" value="${g}" ${x.has(g)?"checked":""}>${s("Checked","\\u5DF2\\u6838\\u5BF9")}</label>`:n==="held"?L:"";return`<div class="row"><span class="tile">${se(g)}</span><div class="grow"><b>${m(p.name)}</b><small><code>${p.original===g?g:p.original+" \\u2192 "+g}</code>${p.back?" \\xB7 "+z(p.back.at):""}</small></div>${b}</div>`}).join(""),f=c?u("details:"+e,s("Edit details","\\u7F16\\u8F91\\u8D44\\u6599"))+u("move:"+e,s("Reschedule","\\u6539\\u671F"))+u("cancel:"+e,s("Cancel booking","\\u53D6\\u6D88\\u9884\\u7EA6"),"danger"):"",h=a?t.items.filter(p=>!p.back).map(p=>he(p.code,e)).join(""):"";M(H(t)+" \\xB7 "+t.title,`\n <div class="line" data-loan="${e}">${$(n)} <span>${m(t.kits.map(p=>p.name).join(" + "))}</span></div>\n ${t.alias||t.note?`<details><summary>${s("Private details","\\u79C1\\u5BC6\\u8D44\\u6599")}</summary><p>${m(t.alias)}</p><p>${m(t.note)}</p></details>`:""}\n <div id="pickup-window" aria-live="polite">${o}</div>\n ${i||a?Pt(a):""}\n <div class="loan-items">${l}</div>\n ${i?`<div class="actions"><button class="solid" type="button" data-act="out:${e}" ${x.size!==t.items.length?"disabled":""}>${s("Check out all","\\u5168\\u90E8\\u501F\\u51FA")}</button><small id="tally">${x.size} / ${t.items.length}</small></div>`:""}\n ${h}${Ot(t)}<div class="actions">${u("print:"+e,s("Print slip","\\u6253\\u5370\\u4EA4\\u63A5\\u5355"),"","print")}${f}</div>\n `,R(t.start,t.end))}function kt(e,t){d(e.items.some(n=>n.code===t&&!n.back)&&!x.has(t),"scan"),e.out?Be(e,t):(x.add(t),ge(e.id))}function Be(e,t){let n=r.desk.pieces.get(t);M(s("Resolve piece","\\u5904\\u7406\\u5F52\\u8FD8")+" \\xB7 "+t,`\n <p>${s("Choose Ready only after inspection. In repair, Missing and Lost close this line and block other pickups.","\\u67E5\\u9A8C\\u540E\\u624D\\u53EF\\u9009\\u62E9\\u53EF\\u7528\\u3002\\u7EF4\\u4FEE\\u4E2D\\u3001\\u5F85\\u627E\\u56DE\\u3001\\u786E\\u8BA4\\u4E22\\u5931\\u5C06\\u7ED3\\u6E05\\u6B64\\u4EF6\\u5E76\\u963B\\u6B62\\u5176\\u4ED6\\u9884\\u7EA6\\u53D6\\u7528\\u3002")}</p>\n ${he(t,e.id)}\n <form data-form="back:${e.id}:${t}">${ze(n,!0)}<div class="actions">${q(s("Record return","\\u786E\\u8BA4\\u5F52\\u8FD8"))}${u("loan:"+e.id,s("Go back","\\u8FD4\\u56DE"))}</div></form>`,n.name)}function Nt(e,t){let n=T(Number(e.dataset.form.split(":")[1])),i=E(n,t)!=="held",o=[];for(let a of e.querySelectorAll("[name=to]")){let c=C(r.desk,[a.value],n.start,n.end,t,n.id);a.disabled=i||c.length>0,o.push(...c)}e.querySelector("button").disabled=!e.querySelector("input:checked:enabled"),P(e.querySelector(".swap-notice"),i?$("missed"):G(o))}function bt(e,t){let n=ce(r.desk,e,t,v()),i=e.items.find(o=>o.code===t);M(s("Swap ","\\u66FF\\u6362 ")+t,`\n <p>${s("Only this booking changes. Confirm the replacement fits the job. Each option matches the original group and is free for the entire reservation.","\\u4EC5\\u53D8\\u66F4\\u672C\\u6B21\\u9884\\u7EA6\\u3002\\u8BF7\\u786E\\u8BA4\\u66FF\\u4EE3\\u8BBE\\u5907\\u9002\\u7528\\u3002\\u9009\\u9879\\u4E0E\\u539F\\u8BBE\\u5907\\u540C\\u7EC4\\uFF0C\\u4E14\\u5728\\u6574\\u4E2A\\u9884\\u7EA6\\u65F6\\u6BB5\\u53EF\\u7528\\u3002")}</p>\n <div class="impact">${H(e)} \\xB7 ${m(e.title)}<small>${R(e.start,e.end)}</small></div>\n ${n.length?`<form data-form="swap:${e.id}:${t}">${n.map((o,a)=>`<label class="option"><input type="radio" name="to" value="${o.code}" ${a===0?"checked":""}><b>${o.code}</b> ${m(o.name)}</label>`).join("")}<div class="swap-notice" aria-live="polite"></div>${q(s("Confirm swap","\\u786E\\u8BA4\\u66FF\\u6362"))}</form>`:`<p>${s("No matching spare. Check repairs, register another piece in this group, or revisit the dates.","\\u65E0\\u540C\\u7EC4\\u5907\\u4EF6\\u3002\\u8BF7\\u68C0\\u67E5\\u7EF4\\u4FEE\\u8FDB\\u5EA6\\u3001\\u767B\\u8BB0\\u540C\\u7EC4\\u8BBE\\u5907\\u6216\\u8C03\\u6574\\u65F6\\u95F4\\u3002")}</p>${u("inspect:"+t,s("View piece","\\u67E5\\u770B\\u8BBE\\u5907"))}`}`,i.name+" \\xB7 "+i.group)}function vt(e){M(s("Change condition","\\u8C03\\u6574\\u72B6\\u6001")+" \\xB7 "+e.code,`<p>${s("Set Ready only after recovery or repair and inspection. Any other state blocks this piece until manually cleared.","\\u4EC5\\u5728\\u627E\\u56DE\\u3001\\u4FEE\\u590D\\u5E76\\u68C0\\u67E5\\u540E\\u624D\\u53EF\\u6807\\u8BB0\\u4E3A\\u53EF\\u7528\\u3002\\u5176\\u4ED6\\u72B6\\u6001\\u4F1A\\u6301\\u7EED\\u963B\\u6B62\\u501F\\u51FA\\uFF0C\\u76F4\\u5230\\u4EBA\\u5DE5\\u89E3\\u9664\\u3002")}</p>\n ${he(e.code)}<form data-form="condition:${e.code}">${ze(e)}${q(s("Save condition","\\u4FDD\\u5B58\\u72B6\\u6001"))}</form>`,e.name)}function yt(e){let t=O(r.desk,e.code).find(i=>i.out),n=r.desk.events.flatMap(({command:i,at:o})=>{if(!("code"in i)||i.code!==e.code)return[];let a="status"in i?w(i.status):i.name+" \\xB7 "+i.group;return[`<li><small>${z(o)}</small>${m(a)}</li>`]});M(e.name,`${t?`<div data-custody="${t.id}">${$(t.end<=v()?"late":"out")}</div>`:$(e.status)}\n ${he(e.code)}<div class="actions">${u("piece:"+e.code,s("Edit piece","\\u7F16\\u8F91\\u8BBE\\u5907"),"","edit")}\n ${t?u("loan:"+t.id,s("Open loan","\\u67E5\\u770B\\u501F\\u51FA\\u8BB0\\u5F55")+" "+H(t),"solid"):u("condition:"+e.code,s("Change condition","\\u8C03\\u6574\\u72B6\\u6001"),"solid")}</div>\n <h3>${s("Equipment history","\\u8BBE\\u5907\\u5386\\u53F2")}</h3><ol>${n.join("")}</ol>`,e.code+" \\xB7 "+e.group)}function $t(e){let t=document.createElement("section");t.id="slip",t.innerHTML=`<h2>GearTern \\xB7 ${H(e)}</h2><p>${s("Pickup / return","\\u53D6\\u8FD8\\u4EA4\\u63A5\\u5355")} \\xB7 ${w(E(e,v()))}</p>\n <p>${R(e.start,e.end,!0)}</p>${e.items.map(n=>`<p>\\u25A1 <b>${n.code}</b> \\xB7 ${m(n.name)} ${n.back?" \\xB7 "+w(n.back.status)+" \\xB7 "+z(n.back.at,!0):""}</p>`).join("")}`,document.body.append(t);try{window.print()}finally{t.remove()}}function ke(e){return B(s("Booking title","\\u9884\\u7EA6\\u6807\\u9898"),"title",e?.title)+`<details ${e?.alias||e?.note?"open":""}><summary>${s("Private details (optional)","\\u79C1\\u5BC6\\u8D44\\u6599\\uFF08\\u53EF\\u9009\\uFF09")}</summary>\n ${B(s("Borrower alias","\\u501F\\u7528\\u4EE3\\u53F7"),"alias",e?.alias,60,!1)}${B(s("Desk note","\\u5DE5\\u4F5C\\u53F0\\u5907\\u6CE8"),"note",e?.note,400,!1)}\n <small>${s("Use a short reference. All edits remain in full backups.","\\u5EFA\\u8BAE\\u4F7F\\u7528\\u7B80\\u77ED\\u4EE3\\u53F7\\u3002\\u5B8C\\u6574\\u5907\\u4EFD\\u5C06\\u4FDD\\u7559\\u5168\\u90E8\\u7F16\\u8F91\\u5386\\u53F2\\u3002")}</small></details>`}var wt=e=>s("Open ","\\u6253\\u5F00 ")+e.title,Ft=e=>u("loan:"+e.id,"","ghost","arrow",wt(e));function Gt(){let e={counter:s("Counter","\\u5DE5\\u4F5C\\u53F0"),bookings:s("Bookings","\\u9884\\u7EA6"),equipment:s("Equipment","\\u8BBE\\u5907"),kits:s("Kits","\\u5957\\u4EF6"),records:s("Records","\\u8BB0\\u5F55")};return`<header><div class="wrap mast">\n <div class="brand">${lt}GearTern</div>\n <nav aria-label="${s("Workspace","\\u5DE5\\u4F5C\\u533A")}">${Object.entries(e).map(([t,n])=>`<button data-act="page:${t}" ${r.page===t?\'aria-current="page"\':""}>${D(t)}${n}</button>`).join("")}</nav>\n <div class="tools">${u("guide",s("Guide","\\u64CD\\u4F5C\\u6307\\u5357"),"plain","guide")}${u("language",s("\\u4E2D\\u6587","English"),"lang")}</div>\n </div></header>\n <div class="strip"><div class="wrap line">\n <span class="dot"></span>${y?`<b>${s("Interactive demo","\\u4E92\\u52A8\\u6F14\\u793A")}</b><span>${s("Sample data \\xB7 Changes stay in this tab","\\u793A\\u4F8B\\u6570\\u636E \\xB7 \\u53D8\\u66F4\\u4EC5\\u5728\\u5F53\\u524D\\u6807\\u7B7E\\u9875\\u6709\\u6548")}</span>${u("reset",s("Reset demo","\\u91CD\\u7F6E\\u6F14\\u793A"),"plain","reset")}`:`<b>${s("Local workstation","\\u672C\\u5730\\u5DE5\\u4F5C\\u7AD9")}</b><span>${s("Saved on this computer","\\u4FDD\\u5B58\\u5728\\u672C\\u673A")} \\xB7 v${r.revision}</span>${u("reload",s("Refresh","\\u5237\\u65B0"),"plain","reset")}`}\n </div></div><div id="sync" role="alert"></div>`}function oe(e,t,n=""){return`<div class="heading"><div><h1>${e}</h1><div class="sub">${t}</div></div><div class="actions">${n}</div></div>`}var Mt=()=>u("book",s("New booking","\\u65B0\\u5EFA\\u9884\\u7EA6"),"solid","plus"),xt=()=>u("piece",s("Add piece","\\u6DFB\\u52A0\\u8BBE\\u5907"),"solid","plus");function Ut(){return`<section class="card welcome"><div>${ue}</div><h2>${s("Start with one piece","\\u4ECE\\u4E00\\u4EF6\\u8BBE\\u5907\\u5F00\\u59CB")}</h2><p>${s("Give each piece a unique code, then combine pieces into reusable kits.","\\u7ED9\\u6BCF\\u4EF6\\u8BBE\\u5907\\u5206\\u914D\\u552F\\u4E00\\u7F16\\u53F7\\uFF0C\\u518D\\u5C06\\u5B83\\u4EEC\\u7EC4\\u5408\\u6210\\u53EF\\u91CD\\u590D\\u4F7F\\u7528\\u7684\\u5957\\u4EF6\\u3002")}</p>\n <div class="actions">${xt()}${y?"":u("example",s("Load example","\\u8F7D\\u5165\\u793A\\u4F8B"))}</div></section>`}function Vt(e){let t=r.desk,n=X(t,e);return n.length?n.map(({loan:i,issues:o},a)=>{let c=o.map(({code:l,reason:f,id:h})=>{let p=i.items.find(L=>L.code===l),g=ce(t,i,l,e);return`<div class="shortage"><span class="tile">${se(l)}</span>\n  <div class="grow"><b>${m(p.name)}</b><small><code>${l}</code> \\xB7 <span class="rust">${w(f)}${h?" #"+h:""}</span></small>\n  <span class="suggest">${g.length?D("swap")+s("Available","\\u53EF\\u66FF\\u6362")+" \\xB7 "+g[0].code+(g.length>1?" +"+(g.length-1):""):s("No matching spare","\\u6682\\u65E0\\u540C\\u7EC4\\u5907\\u4EF6")}</span></div>\n  ${g.length?u("swap:"+i.id+":"+l,s("Swap","\\u66FF\\u6362"),"soft","swap",s("Swap ","\\u66FF\\u6362 ")+l):u(h?"loan:"+h:"condition:"+l,s("Review","\\u67E5\\u770B"),"","",s("Review ","\\u67E5\\u770B ")+l)}</div>`}).join("");return`<section class="card risk" data-zone="risk-${i.id}"><div class="hero">${a===0?ue:""}<div class="flag">${D("warn")}${s("Pickup at risk","\\u53D6\\u4EF6\\u6709\\u98CE\\u9669")}</div>\n <h2>${m(i.title)}</h2><p>${H(i)} \\xB7 ${m(i.kits.map(l=>l.name).join(" + ")||s("Loose pieces","\\u5355\\u4EF6\\u7EC4\\u5408"))}</p>\n <div class="hero-time">${D("clock")}${z(i.start,N(i.start,i.end))}</div></div>\n <div class="parts">${c}</div><div class="card-bottom"><b>${o.length} ${s(o.length===1?"blocker":"blockers","\\u9879\\u5F85\\u89E3\\u51B3")}</b>${u("loan:"+i.id,s("View booking","\\u67E5\\u770B\\u9884\\u7EA6"),"plain","arrow")}</div></section>`}).join(""):`<section class="card clear"><div class="hero">${ue}<div class="flag clearflag">${D("check")}${s("All clear","\\u72B6\\u6001\\u6B63\\u5E38")}</div><h2>${s("No pickups at risk","\\u6CA1\\u6709\\u53D6\\u4EF6\\u98CE\\u9669")}</h2></div>\n <p>${s("No known shortages for upcoming reservations. Confirm each piece at handoff.","\\u540E\\u7EED\\u9884\\u7EA6\\u6682\\u65E0\\u5DF2\\u77E5\\u77ED\\u7F3A\\u3002\\u4EA4\\u63A5\\u65F6\\u8BF7\\u9010\\u4EF6\\u6838\\u5BF9\\u3002")}</p></section>`}function Zt(e){let n=r.desk.loans.filter(o=>!o.cancelled&&E(o,e)!=="closed").sort((o,a)=>{let c=l=>l.out?0:e>=l.end?1:2;return c(o)-c(a)||(o.out?o.end:o.start)-(a.out?a.end:a.start)}),i=n.slice(0,5).map(o=>{let a=E(o,e),c=o.out?o.end:o.start,l=o.items.filter(g=>g.back).length,f=Math.ceil((c-e)/6e4),h=o.out?s(`${l} of ${o.items.length} resolved`,`\\u5DF2\\u5904\\u7406 ${l} / ${o.items.length} \\u4EF6`):s(o.items.length+" pieces",o.items.length+" \\u4EF6\\u8BBE\\u5907"),p=f>0&&f<=60?s("in "+f+" min",f+" \\u5206\\u949F\\u540E"):me(c,!1,N(o.start,o.end));return`<div class="queue-row">\n  <div class="when"><b>${K(c)}</b><small>${p}</small></div>\n  <span class="direction ${o.out?"return":""}">${D(o.out?"back":"out")}</span>\n  <div class="grow"><small class="kicker">${o.out?s("Return","\\u5F52\\u8FD8"):s("Pickup","\\u53D6\\u4EF6")} \\xB7 ${H(o)}</small>\n  <b>${m(o.title)}</b><small>${h}</small></div>\n  <div class="queue-controls">${a==="late"||a==="missed"?$(a):""}${o.out?u("loan:"+o.id,s("Return pieces","\\u5F52\\u8FD8\\u8BBE\\u5907"),"soft"):o.start<=e&&e<o.end?u("loan:"+o.id,s("Pick up","\\u53D6\\u4EF6"),"soft"):u("loan:"+o.id,"","ghost","arrow",wt(o))}</div></div>`}).join("");return`<section class="card queue" data-zone="queue"><div class="card-head"><h2>${s("Desk queue","\\u4EA4\\u63A5\\u961F\\u5217")} <span class="count">${n.length}</span></h2>${u("page:bookings",s("All bookings","\\u5168\\u90E8\\u9884\\u7EA6"),"plain","arrow")}</div>\n ${i||ne(s("Nothing waiting at the counter.","\\u6682\\u65E0\\u4EA4\\u63A5\\u4EFB\\u52A1\\u3002"))}</section>`}function Kt(e){let t=r.desk,n=36e5,i=[...new Set([...X(t,e).flatMap(c=>c.loan.items.map(l=>l.code)),...t.allocations.keys(),...t.pieces.keys()])].slice(0,6),o=Array.from({length:7},(c,l)=>K(e+l*n)),a=i.map(c=>{let l=t.pieces.get(c),f=O(t,c).filter(b=>b.out||b.end>e),h=f.map(b=>{let Se=b.out&&b.end<=e?1/0:b.end,Xe=Math.max(0,(b.start-e)/n*100),Qe=Math.min(700,(Se-e)/n*100)-Xe;return Qe<=0?"":`<rect x="${Xe}" width="${Qe}" height="16" y="4" rx="3" class="${b.out?"taken":"reserve"}"/>`}).join(""),p=f.map(b=>H(b)+" "+R(b.start,b.end)).join(", "),g=f.find(b=>b.out),L=g?g.end<=e?"late":"out":l.status;return`<button class="track" data-act="inspect:${c}" aria-label="${m(c+" "+w(L)+" "+p)}"><code>${c}</code>\n  <svg aria-hidden="true" viewBox="0 0 700 24" preserveAspectRatio="none">${h}</svg><span>${$(L)}</span></button>`}).join("");return`<section class="card timeline"><div class="card-head"><h2>${s("Piece availability","\\u8BBE\\u5907\\u53EF\\u7528\\u6027")}</h2><div class="legend"><span>${w("out")}</span><span>${w("held")}</span></div>${u("availability",s("Check dates","\\u67E5\\u8BE2\\u65F6\\u6BB5"),"","bookings")}</div>\n <div class="ticks"><span>${s("Next 7h","\\u672A\\u6765 7 \\u5C0F\\u65F6")}</span><div>${o.map(c=>"<span>"+c+"</span>").join("")}</div><span>${s("Now","\\u5F53\\u524D")}</span></div>${a}</section>`}function Oe(e){return oe(s("Loan counter","\\u501F\\u8FD8\\u5DE5\\u4F5C\\u53F0"),`${me(e,!0)} <span>\\xB7</span> ${K(e)} ${ee}${r.offset>0?" \\xB7 "+s("Demo clock","\\u6F14\\u793A\\u65F6\\u949F"):""}`,r.desk.pieces.size?Mt():"")+(r.desk.pieces.size?`<div class="grid"><div class="stack">${Vt(e)}</div>${Zt(e)}</div>${Kt(e)}`:Ut())}function Lt(){return`<div class="search">${D("search")}<input type="search" autocomplete="off" aria-label="${s("Filter","\\u7B5B\\u9009")}" placeholder="${s("Filter by name or code","\\u6309\\u540D\\u79F0\\u6216\\u7F16\\u53F7\\u7B5B\\u9009")}"></div>`}function _t(e){let t=new Set(X(r.desk,e).map(i=>i.loan.id)),n=[...r.desk.loans].sort((i,o)=>i.start-o.start).map(i=>{let o=E(i,e);return`<div class="row" data-loan="${i.id}" data-filter="${m(i.items.map(a=>a.code).join(" "))}"><code>${H(i)}</code>\n  <div class="grow"><b>${m(i.title)}</b><small>${R(i.start,i.end)}</small><small>${m(i.kits.map(a=>a.name).join(" + "))} \\xB7 ${i.items.length} ${s("pieces","\\u4EF6")}</small></div>\n  ${t.has(i.id)?$("risk"):$(o)}${Ft(i)}</div>`}).join("");return oe(s("Bookings","\\u9884\\u7EA6"),ee+" \\xB7 "+s("Open a booking for pickup, returns or history.","\\u6253\\u5F00\\u9884\\u7EA6\\u529E\\u7406\\u53D6\\u8FD8\\u6216\\u67E5\\u770B\\u5386\\u53F2\\u3002"),u("availability",s("Check dates","\\u67E5\\u8BE2\\u65F6\\u6BB5"),"","bookings")+Mt())+Lt()+`<section class="card">${n||ne(s("No bookings yet.","\\u6682\\u65E0\\u9884\\u7EA6\\u3002"))}</section>`}function St(e,t){let n=O(r.desk,e).find(i=>i.out);return n?n.end<=t?"late":"out":r.desk.pieces.get(e).status}function Jt(e){let t=[...r.desk.pieces.values()].map(n=>{let i=St(n.code,e);return`<div class="row" data-piece="${n.code}" data-filter=""><span class="tile">${se(n.code)}</span>\n  <div class="grow"><b>${m(n.name)}</b><small><code>${n.code}</code> \\xB7 ${m(n.group)}</small></div>\n  ${$(i)}${u("inspect:"+n.code,"","ghost","arrow",s("Open ","\\u6253\\u5F00 ")+n.code)}</div>`}).join("");return oe(s("Equipment","\\u8BBE\\u5907"),r.desk.pieces.size+s(" tracked pieces \\xB7 Open a piece to edit or change its condition."," \\u4EF6\\u8BBE\\u5907 \\xB7 \\u6253\\u5F00\\u8BBE\\u5907\\u53EF\\u7F16\\u8F91\\u8D44\\u6599\\u6216\\u8C03\\u6574\\u72B6\\u6001\\u3002"),xt())+Lt()+`<section class="card">${t||ne(s("No pieces yet.","\\u6682\\u65E0\\u8BBE\\u5907\\u3002"))}</section>`}function Wt(){return oe(s("Reusable kits","\\u53EF\\u590D\\u7528\\u5957\\u4EF6"),s("Edits apply to new bookings only.","\\u7F16\\u8F91\\u4EC5\\u5F71\\u54CD\\u4EE5\\u540E\\u7684\\u65B0\\u9884\\u7EA6\\u3002"),u("kit",s("New kit","\\u65B0\\u5EFA\\u5957\\u4EF6"),"solid","plus"))+`<div class="kit-grid">${r.desk.kits.map(e=>`<section class="card kit"><span class="tile">${D("kits")}</span><h2>${m(e.name)}</h2>\n ${e.codes.map(t=>`<p><code>${t}</code> \\xB7 ${m(r.desk.pieces.get(t).name)}</p>`).join("")}<div class="actions">${u("kit:"+e.id,s("Edit kit","\\u7F16\\u8F91\\u5957\\u4EF6"),"","edit")}${u("book:"+e.id,s("Book kit","\\u9884\\u7EA6\\u5957\\u4EF6"),"soft","plus")}</div></section>`).join("")||ne(s("Add equipment first, then build a kit here.","\\u5148\\u6DFB\\u52A0\\u8BBE\\u5907\\uFF0C\\u7136\\u540E\\u5728\\u6B64\\u521B\\u5EFA\\u5957\\u4EF6\\u3002"))}</div>`}function Yt(){let e=r.desk;return oe(s("Records","\\u8BB0\\u5F55"),s("Keep private copies in a protected location.","\\u8BF7\\u5728\\u5B89\\u5168\\u4F4D\\u7F6E\\u4FDD\\u5B58\\u79C1\\u5BC6\\u526F\\u672C\\u3002"))+`<div class="grid files"><section class="card"><h2>${s("Full backup","\\u5B8C\\u6574\\u5907\\u4EFD")}</h2>\n <p>${s("Includes all private aliases, notes and change history in unencrypted JSON. Only restore trusted, unmodified files.","\\u672A\\u52A0\\u5BC6 JSON \\u5305\\u542B\\u79C1\\u5BC6\\u4EE3\\u53F7\\u3001\\u5907\\u6CE8\\u548C\\u6240\\u6709\\u53D8\\u66F4\\u5386\\u53F2\\u3002\\u4EC5\\u6062\\u590D\\u53EF\\u4FE1\\u4E14\\u672A\\u7ECF\\u4FEE\\u6539\\u7684\\u6587\\u4EF6\\u3002")}</p>\n <div class="actions">${u("backup",s("Download backup","\\u4E0B\\u8F7D\\u5907\\u4EFD"),"solid","down")}${r.recovery?u("recovery",s("Download previous ledger","\\u4E0B\\u8F7D\\u6062\\u590D\\u524D\\u7684\\u8BB0\\u5F55")):""}</div>\n <hr><h2>${s("Restore a backup","\\u4ECE\\u5907\\u4EFD\\u6062\\u590D")}</h2><p>${s("Review a v1 file before replacing this ledger. Limit 4 MiB.","\\u5728\\u66FF\\u6362\\u5F53\\u524D\\u8BB0\\u5F55\\u524D\\u68C0\\u67E5 v1 \\u6587\\u4EF6\\u3002\\u4E0A\\u9650\\u4E3A 4 MiB\\u3002")}</p>\n <label>${s("Choose backup","\\u9009\\u62E9\\u5907\\u4EFD")}<input type="file" accept=".json,application/json"></label></section>\n <section class="card"><h2>${s("Movement report","\\u501F\\u8FD8\\u660E\\u7EC6")}</h2><p>${s("One row per booked piece with UTC times and outcomes. Excludes booking titles, aliases and notes. Check equipment names before sharing.","\\u6BCF\\u4EF6\\u9884\\u7EA6\\u8BBE\\u5907\\u4E00\\u884C\\uFF0C\\u542B UTC \\u65F6\\u95F4\\u53CA\\u7ED3\\u679C\\u3002\\u4E0D\\u542B\\u9884\\u7EA6\\u6807\\u9898\\u3001\\u4EE3\\u53F7\\u548C\\u5907\\u6CE8\\u3002\\u5206\\u4EAB\\u524D\\u8BF7\\u68C0\\u67E5\\u8BBE\\u5907\\u540D\\u79F0\\u3002")}</p>${u("csv",s("Export CSV","\\u5BFC\\u51FA CSV"),"","down")}\n <hr><h2>${s("Ledger usage","\\u8BB0\\u5F55\\u7528\\u91CF")}</h2><p>${e.events.length.toLocaleString()} / 20,000 ${s("changes","\\u6B21\\u53D8\\u66F4")} \\xB7 ${e.itemCount.toLocaleString()} / 50,000 ${s("booked pieces","\\u4EF6\\u6B21\\u9884\\u7EA6")}</p>\n <p>${s("Open a booking for its full timeline and printable slip.","\\u6253\\u5F00\\u9884\\u7EA6\\uFF0C\\u53EF\\u67E5\\u770B\\u5B8C\\u6574\\u65F6\\u95F4\\u7EBF\\u5E76\\u6253\\u5370\\u4EA4\\u63A5\\u5355\\u3002")}</p></section></div>`}function Pe(e){let t=e.toLowerCase().trim();for(let n of F.querySelectorAll("[data-filter]"))n.hidden=!(n.textContent+" "+n.dataset.filter).toLowerCase().includes(t)}function Ne(e){let t=F.querySelector("main");if(r.page==="counter")P(t,Oe(e));else if(r.page==="bookings"||r.page==="equipment"){let n=new Set(X(r.desk,e).map(i=>i.loan.id));for(let i of t.querySelectorAll("[data-filter]")){let o=Number(i.dataset.loan),a=i.dataset.piece,c=a?St(a,e):n.has(o)?"risk":E(r.desk.loans[o-1],e),l=i.querySelector(".badge");l.classList.contains(c)||(l.outerHTML=$(c))}Pe(t.querySelector("input[type=search]").value)}}function Fe(){let e=v();F.innerHTML=Gt()+\'<main class="wrap">\'+({counter:Oe,bookings:_t,equipment:Jt,kits:Wt,records:Yt}[r.page]??Oe)(e)+\'</main><footer class="wrap">GearTern 0.1.0 \\xB7 \'+s("Local equipment desk","\\u672C\\u5730\\u8BBE\\u5907\\u501F\\u8FD8\\u53F0")+"</footer>",document.documentElement.lang=s("en","zh-CN"),document.title="GearTern \\xB7 "+s("Equipment desk","\\u8BBE\\u5907\\u501F\\u8FD8\\u53F0")}function Ct(e,t){return[...r.desk.pieces.values()].map(n=>{let i=C(r.desk,[n.code],e,t,v());return`<div class="row"><div class="grow"><b>${m(n.name)}</b><small>${n.code}</small>${G(i)}</div>${i.length?"":$("ready")}</div>`}).join("")}var A=(e,t)=>String(e.get(t)??"").trim();function Ge(e){let t=e.get("code");return d(typeof t=="string"&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,31}$/.test(t),"code"),t.toUpperCase()}var Ue=e=>({title:A(e,"title"),note:A(e,"note"),alias:A(e,"alias")}),be=e=>({codes:e.getAll("codes").map(String),kits:e.getAll("kits").map(Number)});function ve(e){let t=He(A(e,"start")),n=He(A(e,"end"));return d(t<n&&n>v(),"window"),{start:t,end:n}}function Ve(e){return`<div class="two">${B(s("Pickup","\\u53D6\\u4EF6\\u65F6\\u95F4"),"start",Q(e?.start??v()),16,!0,"datetime-local")}${B(s("Due","\\u5E94\\u8FD8\\u65F6\\u95F4"),"end",Q(e?.end??v()+72e5),16,!0,"datetime-local")}</div><small>${ee} \\xB7 ${s("End time is exclusive.","\\u4E0D\\u542B\\u7ED3\\u675F\\u65F6\\u523B\\u3002")}</small>`}function Et(e=[]){return`<fieldset><legend>${s("Individual pieces","\\u5355\\u4EF6\\u8BBE\\u5907")}</legend><div class="picks">${[...r.desk.pieces.values()].map(t=>`<label class="option"><input type="checkbox" name="codes" value="${t.code}" ${e.includes(t.code)?"checked":""}><code>${t.code}</code>${m(t.name)}</label>`).join("")}</div></fieldset>`}function Xt(e){return r.desk.kits.length?`<fieldset><legend>${s("Kits","\\u5957\\u4EF6")}</legend>${r.desk.kits.map(t=>`<label class="option"><input type="checkbox" name="kits" value="${t.id}" ${e===t.id?"checked":""}><span>${m(t.name)}<small>${t.codes.join(" \\xB7 ")}</small></span></label>`).join("")}</fieldset>`:""}function ye(e){let t=e.querySelector("#preview");if(!t)return;let n=new FormData(e);try{let{start:i,end:o}=ve(n),[a,c]=e.dataset.form.split(":");if(a==="availability"){t.innerHTML=Ct(i,o);return}let{codes:l,kits:f}=be(n),h=a==="move"?r.desk.loans[Number(c)-1]:void 0,p=h?h.items.map(b=>b.code):[...f.flatMap(b=>r.desk.kits[b-1].codes),...l],g=p.filter((b,Se)=>p.indexOf(b)!==Se),L=C(r.desk,[...new Set(p)],i,o,v(),h?.id);t.innerHTML=g.length?`<div class="warning">${s("Selected twice","\\u91CD\\u590D\\u9009\\u62E9")} \\xB7 ${g.join(", ")}</div>`:L.length?G(L):`<div class="impact">${p.length?p.length+s(" pieces available"," \\u4EF6\\u8BBE\\u5907\\u53EF\\u7528"):s("Select at least one piece or kit.","\\u8BF7\\u81F3\\u5C11\\u9009\\u62E9\\u4E00\\u4EF6\\u8BBE\\u5907\\u6216\\u4E00\\u4E2A\\u5957\\u4EF6\\u3002")}</div>`}catch{t.innerHTML=`<div class="warning">${s("Check dates and local times.","\\u8BF7\\u68C0\\u67E5\\u65E5\\u671F\\u548C\\u672C\\u5730\\u65F6\\u95F4\\u3002")}</div>`}}function Ze(e,t,n="",i=""){M(e,`<form data-form="${t}">${n}<div id="preview" aria-live="polite"></div>${i?q(i):""}</form>`),ye(document.querySelector("#sheet form"))}function Tt(e){if(!r.desk.pieces.size){$e();return}Ze(s("New booking","\\u65B0\\u5EFA\\u9884\\u7EA6"),"book",ke()+Ve()+Xt(e)+Et(),s("Reserve all","\\u786E\\u8BA4\\u9884\\u7EA6"))}function Dt(e){Ze(s("Reschedule","\\u6539\\u671F"),"move:"+e.id,Ve(e),s("Save dates","\\u4FDD\\u5B58\\u65F6\\u95F4"))}function Rt(){Ze(s("Check availability","\\u67E5\\u8BE2\\u53EF\\u7528\\u6027"),"availability",Ve())}function $e(e){let t=[...new Set([...r.desk.pieces.values()].map(n=>n.group))];M(e?s("Edit piece","\\u7F16\\u8F91\\u8BBE\\u5907"):s("Add piece","\\u6DFB\\u52A0\\u8BBE\\u5907"),`<form data-form="piece:${e?.code??""}">\n ${e?`<code>${e.code}</code>`:fe()+"<small>"+s("Permanent \\xB7 A\\u2013Z, 0\\u20139, dot, underscore or hyphen.","\\u6C38\\u4E45\\u7F16\\u53F7 \\xB7 \\u5B57\\u6BCD\\u3001\\u6570\\u5B57\\u3001\\u70B9\\u3001\\u4E0B\\u5212\\u7EBF\\u6216\\u77ED\\u6A2A\\u7EBF\\u3002")+"</small>"}\n ${B(s("Name","\\u540D\\u79F0"),"name",e?.name)}\n <label>${s("Replacement group","\\u66FF\\u6362\\u7EC4")}<input name="group" list="groups" maxlength="40" required value="${m(e?.group??"")}"></label>\n <datalist id="groups">${t.map(n=>`<option value="${m(n)}"></option>`).join("")}</datalist>\n <small>${s("Use exactly the same group for interchangeable pieces. Existing reservations keep their original names and groups.","\\u53EF\\u4E92\\u6362\\u8BBE\\u5907\\u987B\\u4F7F\\u7528\\u5B8C\\u5168\\u76F8\\u540C\\u7684\\u7EC4\\u540D\\u3002\\u5DF2\\u6709\\u9884\\u7EA6\\u4F1A\\u4FDD\\u7559\\u539F\\u540D\\u79F0\\u548C\\u7EC4\\u540D\\u3002")}</small>\n ${q(s("Save piece","\\u4FDD\\u5B58\\u8BBE\\u5907"))}</form>`)}function Ht(e){if(!r.desk.pieces.size){$e();return}M(e?s("Edit kit","\\u7F16\\u8F91\\u5957\\u4EF6"):s("New kit","\\u65B0\\u5EFA\\u5957\\u4EF6"),`<form data-form="kit:${e?.id??0}">${B(s("Kit name","\\u5957\\u4EF6\\u540D\\u79F0"),"name",e?.name)}${Et(e?.codes)}${q(s("Save kit","\\u4FDD\\u5B58\\u5957\\u4EF6"))}</form>`)}function qt(){M(s("Counter guide","\\u64CD\\u4F5C\\u6307\\u5357"),`\n ${y?`<p>${s("Practice with synthetic data only. Reloading closes this temporary desk.","\\u8BF7\\u4EC5\\u4F7F\\u7528\\u865A\\u6784\\u6570\\u636E\\u3002\\u5237\\u65B0\\u9875\\u9762\\u4F1A\\u6E05\\u7A7A\\u672C\\u6B21\\u6F14\\u793A\\u53D8\\u66F4\\u3002")}</p>`:""}\n <h3>${s("Photography club walkthrough","\\u6444\\u5F71\\u793E\\u4EA4\\u63A5\\u6F14\\u7EC3")}</h3>\n <ol><li>${s("Open Return pieces for Harbor interviews. Type BAT-01 and press Enter. Inspect it, then record a Ready return.","\\u5728 Harbor interviews \\u4E2D\\u9009\\u62E9\\u5F52\\u8FD8\\u8BBE\\u5907\\uFF0C\\u8F93\\u5165 BAT-01 \\u5E76\\u6309\\u56DE\\u8F66\\u3002\\u67E5\\u9A8C\\u540E\\u9009\\u62E9\\u53EF\\u7528\\u5E76\\u786E\\u8BA4\\u5F52\\u8FD8\\u3002")}</li>\n <li>${s("Swap the damaged MIC-01 for MIC-02 on Night market. This changes just that reservation.","\\u5728 Night market \\u4E2D\\u7528 MIC-02 \\u66FF\\u6362\\u53D7\\u635F\\u7684 MIC-01\\u3002\\u53EA\\u6709\\u6B64\\u9884\\u7EA6\\u4F1A\\u6539\\u53D8\\u3002")}</li>\n <li>${s("There is no spare cable. In this example the crew finds CBL-01 in a side pocket. Review it and set Ready after inspection.","\\u6CA1\\u6709\\u5907\\u7528\\u7EBF\\u7F06\\u3002\\u5047\\u8BBE\\u7EC4\\u5458\\u5728\\u4FA7\\u888B\\u627E\\u5230\\u4E86 CBL-01\\uFF0C\\u67E5\\u770B\\u8BBE\\u5907\\u5E76\\u67E5\\u9A8C\\uFF0C\\u786E\\u8BA4\\u65E0\\u8BEF\\u540E\\u8BBE\\u4E3A\\u53EF\\u7528\\u3002")}</li>\n <li>${y?s("Open Night market, jump to pickup, scan or tick every piece, then check out all. Reset to try again.","\\u6253\\u5F00 Night market\\uFF0C\\u8DF3\\u5230\\u53D6\\u4EF6\\u65F6\\u95F4\\uFF0C\\u626B\\u63CF\\u6216\\u52FE\\u9009\\u6BCF\\u4E00\\u4EF6\\u8BBE\\u5907\\u5E76\\u5168\\u90E8\\u501F\\u51FA\\u3002\\u53EF\\u91CD\\u7F6E\\u540E\\u91CD\\u8BD5\\u3002"):s("At pickup time open the booking. Scan or tick each piece, then check out all.","\\u53D6\\u4EF6\\u65F6\\u6253\\u5F00\\u9884\\u7EA6\\u3002\\u626B\\u63CF\\u6216\\u52FE\\u9009\\u6BCF\\u4E00\\u4EF6\\u8BBE\\u5907\\u540E\\u5168\\u90E8\\u501F\\u51FA\\u3002")}</li></ol>\n <h3>${s("Desk rules","\\u5DE5\\u4F5C\\u53F0\\u89C4\\u5219")}</h3>\n <p>${s("Use a keyboard scanner that sends Enter. Overdue pieces block later loans until resolved. Missed reservations remain in history. Equipment changes never rewrite earlier records.","\\u4F7F\\u7528\\u81EA\\u52A8\\u53D1\\u9001\\u56DE\\u8F66\\u7684\\u952E\\u76D8\\u626B\\u63CF\\u67AA\\u3002\\u903E\\u671F\\u8BBE\\u5907\\u4F1A\\u963B\\u6B62\\u540E\\u7EED\\u501F\\u51FA\\uFF0C\\u76F4\\u81F3\\u5904\\u7406\\u5B8C\\u6BD5\\u3002\\u672A\\u53D6\\u4EF6\\u9884\\u7EA6\\u4FDD\\u7559\\u5728\\u5386\\u53F2\\u4E2D\\u3002\\u8BBE\\u5907\\u53D8\\u66F4\\u4E0D\\u4F1A\\u6539\\u5199\\u65E7\\u8BB0\\u5F55\\u3002")}</p>\n ${u("close",s("Got it","\\u77E5\\u9053\\u4E86"),"solid")}`)}var Je="",xe=0;function Ke(e,t){let n=document.createElement("a"),i=URL.createObjectURL(new Blob([e],{type:t.endsWith("csv")?"text/csv;charset=utf-8":"application/json"}));n.href=i,n.download="geartern-"+new Date().toISOString().replace(/[:.]/g,"-")+"-"+t,n.click(),setTimeout(()=>URL.revokeObjectURL(i),15e3)}function Le(){k.close(),Me&&(Ne(v()),Me=!1),k.innerHTML="",Je="",x.clear()}function U(e){Me=!1,Le(),Fe(),e&&(xe=e,ge(e))}async function j(e,t){await pt(e),U(t),Ae(s("Change recorded","\\u5DF2\\u4FDD\\u5B58\\u53D8\\u66F4"))}function we(e,t,n,i){M(e,`<p>${t}</p>${u(n,i,"solid")}`)}async function Qt(e){let[t,n,i]=e.split(":"),o=Number(n),a=r.desk.pieces.get(n);if(!y&&["print","csv","backup","recovery"].includes(t)){let c=await I("revision");r.stale=c.revision!==r.revision,d(!r.stale,"stale")}switch(t){case"close":Le();break;case"page":r.page=n,U(),window.scrollTo(0,0);break;case"language":r.zh=!r.zh,Fe();break;case"guide":qt();break;case"reload":await qe(),U();break;case"reset":we(s("Reset demo","\\u91CD\\u7F6E\\u6F14\\u793A"),s("Discard changes in this tab and start again with the photography club.","\\u653E\\u5F03\\u6B64\\u6807\\u7B7E\\u9875\\u7684\\u53D8\\u66F4\\uFF0C\\u91CD\\u65B0\\u8F7D\\u5165\\u6444\\u5F71\\u793E\\u793A\\u4F8B\\u3002"),"seed",s("Reset this tab","\\u91CD\\u7F6E\\u5F53\\u524D\\u6807\\u7B7E\\u9875"));break;case"example":we(s("Photography club","\\u6444\\u5F71\\u793E"),s("This adds permanent synthetic records to the empty ledger. Download a blank backup first if you want to restore it later.","\\u793A\\u4F8B\\u5C06\\u6C38\\u4E45\\u5199\\u5165\\u7A7A\\u767D\\u8BB0\\u5F55\\u3002\\u82E5\\u8981\\u6062\\u590D\\u7A7A\\u767D\\u72B6\\u6001\\uFF0C\\u8BF7\\u5148\\u4E0B\\u8F7D\\u7A7A\\u767D\\u5907\\u4EFD\\u3002"),"seed",s("Add example data","\\u6DFB\\u52A0\\u793A\\u4F8B\\u6570\\u636E"));break;case"seed":await ft(),r.page="counter",U();break;case"jump":d(y),r.offset=Math.max(r.offset,T(o).start-Date.now()),U(o);break;case"loan":xe=o,x.clear(),ge(o);break;case"piece":$e(a);break;case"kit":Ht(r.desk.kits[o-1]);break;case"inspect":yt(a);break;case"condition":vt(a);break;case"book":Tt(o);break;case"move":Dt(T(o));break;case"availability":Rt();break;case"details":M(s("Edit details","\\u7F16\\u8F91\\u8D44\\u6599"),`<form data-form="details:${o}">${ke(T(o))}${q(s("Save details","\\u4FDD\\u5B58\\u8D44\\u6599"))}</form>`);break;case"cancel":we(s("Cancel booking","\\u53D6\\u6D88\\u9884\\u7EA6"),s("Release the entire reservation and retain its history?","\\u91CA\\u653E\\u6B64\\u9884\\u7EA6\\u5168\\u90E8\\u8BBE\\u5907\\u5E76\\u4FDD\\u7559\\u5386\\u53F2\\uFF1F"),"cancelled:"+o,s("Release reservation","\\u91CA\\u653E\\u9884\\u7EA6"));break;case"cancelled":await j({type:"cancel",id:o});break;case"swap":bt(T(o),i);break;case"out":await j({type:"out",id:o,codes:[...x]},o);break;case"back":Be(T(o),i);break;case"print":$t(T(o));break;case"backup":Ke(await at(r.desk),"backup.json");break;case"csv":Ke(rt(r.desk,v()),"movements.csv");break;case"recovery":Ke((await I("recovery")).data,"previous.json");break;case"restore":await mt(Je),U(),Ae(s("Ledger restored","\\u8BB0\\u5F55\\u5DF2\\u6062\\u590D"));break}}async function en(e){let[t,n,i]=e.dataset.form.split(":"),o=Number(n),a=new FormData(e),c=A(a,"status"),l=A(a,"name");switch(t){case"piece":await j({type:n?"edit":"piece",code:n||Ge(a),name:l,group:A(a,"group")});break;case"condition":r.desk.pieces.get(n)?.status===c?Le():await j({type:"condition",code:n,status:c});break;case"scan":{e.reset(),kt(T(xe),Ge(a));break}case"swap":await j({type:"swap",id:o,from:i,to:A(a,"to")});break;case"back":d(c!=="retired"),await j({type:"back",id:o,code:i,status:c},o);break;case"book":await j({type:"book",...Ue(a),...ve(a),...be(a)},r.desk.loans.length+1);break;case"kit":await j({type:"kit",id:o,name:l,codes:be(a).codes});break;case"move":await j({type:"move",id:o,...ve(a)},o);break;case"details":await j({type:"details",id:o,...Ue(a)},o);break}}async function tn(e){d(e.size<=Y,"oversizedBackup");try{let t=new TextDecoder("utf-8",{fatal:!0,ignoreBOM:!0}).decode(await e.arrayBuffer()),n=await de(t,y?1/0:v());Je=t,we(s("Replace current ledger?","\\u66FF\\u6362\\u5F53\\u524D\\u8BB0\\u5F55\\uFF1F"),s(`Incoming backup contains ${n.pieces.size} pieces, ${n.loans.length} bookings and ${n.events.length} changes. It will replace all ${r.desk.events.length} current changes. `,`\\u5907\\u4EFD\\u5305\\u542B ${n.pieces.size} \\u4EF6\\u8BBE\\u5907\\u3001${n.loans.length} \\u6761\\u9884\\u7EA6\\u548C ${n.events.length} \\u6B21\\u53D8\\u66F4\\uFF0C\\u5C06\\u66FF\\u6362\\u73B0\\u6709\\u7684 ${r.desk.events.length} \\u6B21\\u53D8\\u66F4\\u3002`)+(y?s("The current tab cannot undo this.","\\u6B64\\u6807\\u7B7E\\u9875\\u65E0\\u6CD5\\u64A4\\u9500\\u3002"):s("The server retains only the most recent pre-restore copy.","\\u670D\\u52A1\\u5668\\u53EA\\u4FDD\\u7559\\u6700\\u8FD1\\u4E00\\u6B21\\u6062\\u590D\\u524D\\u7684\\u526F\\u672C\\u3002")),"restore",s("Replace ledger","\\u66FF\\u6362\\u8BB0\\u5F55"))}catch{throw Error("invalid")}}async function We(e){if(!r.busy){r.busy=!0;try{await e()}catch(t){je(t)}finally{r.busy=!1}}}document.addEventListener("click",e=>{let t=e.target.closest("button[data-act]");t&&We(()=>Qt(t.dataset.act))});k.addEventListener("cancel",e=>{e.preventDefault(),r.busy||Le()});function Ye(e,t){let n=e.target;n instanceof HTMLInputElement&&n.name==="code"&&t&&/[\\r\\n]/.test(t)&&(e.preventDefault(),n.value="",je(Error("code")))}k.addEventListener("beforeinput",e=>Ye(e,e.data));k.addEventListener("paste",e=>Ye(e,e.clipboardData?.getData("text/plain")));k.addEventListener("drop",e=>Ye(e,e.dataTransfer?.getData("text/plain")));k.addEventListener("submit",e=>{e.preventDefault(),We(()=>en(e.target))});document.addEventListener("input",e=>{let t=e.target;t.type==="search"?Pe(t.value):t.form&&["codes","kits","start","end"].includes(t.name)&&ye(t.form)});document.addEventListener("change",e=>{let t=e.target;if(t.type==="file"&&t.files?.length){let n=t.files[0];t.value="",We(()=>tn(n))}if(t.name==="to"&&Ie(v()),t.name==="stage"){t.checked?x.add(t.value):x.delete(t.value);let n=T(xe).items.length;k.querySelector(\'[data-act^="out:"]\').disabled=n!==x.size,k.querySelector("#tally").textContent=x.size+" / "+n}});var Me=!1,_e=!1;async function zt(e=""){try{if(y)await qe();else if(!await ut(e))return;U()}catch(i){if(_e)return;F.textContent="GearTern \\xB7 "+ie(i),r.zh=!0,F.append(document.createElement("br"),ie(i)),r.zh=!1;return}if(_e)return;_e=!0;let t=v();function n(){if(document.hidden||r.busy)return;let i=v(),o=Math.min(t,i),a=Math.max(t,i),c=l=>o<l&&l<=a;if(!(Math.floor(t/6e4)===Math.floor(i/6e4)&&!r.desk.loans.some(l=>c(l.start)||c(l.end))))if(t=i,k.open){Me=!0;let l=k.querySelector("form");l&&ye(l),Ie(i)}else Ne(i)}document.addEventListener("visibilitychange",n),setInterval(async()=>{if(document.hidden||r.busy)return;let i=r.revision;if(n(),y)return;let o=document.querySelector("#sync");try{let a=await I("revision");if(r.busy||i!==r.revision)return;r.stale=a.revision!==i;let c=r.stale?ie(Error("stale"))+u("reload",s("Reload ledger","\\u91CD\\u65B0\\u8F7D\\u5165")):"";P(o,c)}catch{o.textContent=s("Disconnected. Reopen the server link to verify changes.","\\u8FDE\\u63A5\\u4E2D\\u65AD\\uFF0C\\u8BF7\\u91CD\\u65B0\\u6253\\u5F00\\u670D\\u52A1\\u5668\\u94FE\\u63A5\\u6838\\u5BF9\\u53D8\\u66F4\\u3002")}},4e3)}if(y)zt();else{let t=function(){let n=dt();e=e.then(()=>zt(n))};nn=t;let e=Promise.resolve();window.addEventListener("hashchange",t),t()}var nn;})();\n</script></body></html>\n');
      return;
    }
    if (req.url !== "/api" || req.method !== "POST") return reply(404);
    const provided = Buffer.from(h.authorization ?? "");
    if (h.origin !== `http://${host}` || h["sec-fetch-site"] && h["sec-fetch-site"] !== "same-origin" || provided.length !== secret.length || !timingSafeEqual(provided, secret))
      return reply(403);
    if (h["content-type"] !== "application/json" || h["content-encoding"]) return reply(415);
    if (Number(h["content-length"]) > limit) {
      req.resume();
      return reply(413);
    }
    const parts = [];
    let size = 0;
    for await (const part of req) {
      size += part.length;
      if (size > limit) return reply(413);
      parts.push(part);
    }
    try {
      const body = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(parts));
      reply(200, await api(body));
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      if (message === "stale") return reply(409, { error: "stale" });
      if (e.code === "ERR_SQLITE_ERROR")
        return reply(500, { error: "storage" });
      const allowed = [
        "collision",
        "unknown",
        "custody",
        "clock",
        "code",
        "locked",
        "size",
        "window",
        "duplicate",
        "full",
        "incomplete",
        "incompatible"
      ];
      reply(400, { error: allowed.includes(message) ? message : "invalid" });
    }
  }
  const server = createServer({ requestTimeout: 15e3, headersTimeout: 1e4 }, (req, res) => {
    handle(req, res).catch(() => res.destroy());
  });
  server.once("error", () => {
    db.close();
    console.error("Cannot open the loopback port.");
    process.exitCode = 1;
  });
  server.listen(port, "127.0.0.1", () => {
    const address = server.address();
    check(address && typeof address === "object");
    host = "127.0.0.1:" + address.port;
    console.log(
      "GearTern 0.1.0 \xB7 Open this private link on this workstation. Keep it secret. Ctrl+C to stop."
    );
    console.log(`http://${host}/#${token}`);
  });
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => server.close(() => db.close()));
}
serve().catch(() => {
  console.error(
    "GearTern could not start. Check the port, private data directory, permissions, database version and integrity. Keep the original files for recovery."
  );
  process.exitCode = 1;
});
