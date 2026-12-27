// Commands are the only way in, including during backup replay. Clocks and I/O live outside.
export const conditions = ['ready', 'service', 'missing', 'lost', 'retired'] as const
export type Condition = (typeof conditions)[number]
type Identity = { code: string; name: string; group: string }
export type Piece = Identity & { status: Condition }
export type Kit = { id: number; name: string; codes: string[] }
type Details = { title: string; alias: string; note: string }
type Window = { start: number; end: number }
export type Item = Identity & { original: string; back?: { at: number; status: Condition } }
export type Loan = Details &
  Window & { id: number; kits: Kit[]; items: Item[]; out?: number; cancelled?: number }
export type Command =
  | ({ type: 'piece' | 'edit' } & Identity)
  | { type: 'condition'; code: string; status: Condition }
  | ({ type: 'kit' } & Kit)
  | ({ type: 'book'; kits: number[]; codes: string[] } & Details & Window)
  | ({ type: 'details'; id: number } & Details)
  | ({ type: 'move'; id: number } & Window)
  | { type: 'cancel'; id: number }
  | { type: 'swap'; id: number; from: string; to: string }
  | { type: 'out'; id: number; codes: string[] }
  | { type: 'back'; id: number; code: string; status: Exclude<Condition, 'retired'> }
export type Entry = { at: number; command: Command }
export type Desk = {
  itemCount: number
  allocations: Map<string, Set<number>>
  pieces: Map<string, Piece>
  kits: Kit[]
  loans: Loan[]
  events: Entry[]
}
export function empty(): Desk {
  return {
    itemCount: 0,
    allocations: new Map(),
    pieces: new Map(),
    kits: [],
    loans: [],
    events: [],
  }
}
export const maxEvents = 20000
export const maxGroup = 64
export const maxBytes = 4 * 1024 * 1024
export function check(ok: unknown, why = 'invalid'): asserts ok {
  if (!ok) throw new Error(why)
}
export function exact(v: unknown, keys: string) {
  check(v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype)
  const fields = keys.split(' ')
  check(Object.keys(v).length === fields.length && fields.every((k) => Object.hasOwn(v, k)))
}
function label(v: string, max = 80, optional = false) {
  check(
    typeof v === 'string' &&
      v.length <= max &&
      (optional || v.length > 0) &&
      v === v.trim() &&
      !/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069\ud800-\udfff]/u.test(v),
  )
}
function identifier(v: number) {
  check(Number.isSafeInteger(v) && v > 0)
}
function asset(code: string) {
  check(typeof code === 'string' && /^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(code), 'code')
}
function distinct<T>(list: T[], validate: (x: T) => void) {
  check(Array.isArray(list) && list.length <= maxGroup, 'size')
  list.forEach(validate)
  check(new Set(list).size === list.length, 'duplicate')
}
function timestamp(n: number) {
  check(Number.isSafeInteger(n) && n >= 946684800000 && n < 4102444800000, 'clock')
}
function windowOf(c: Window, at: number) {
  timestamp(c.start)
  timestamp(c.end)
  check(c.start < c.end && c.end > at, 'window')
  return { start: c.start, end: c.end }
}
function details(c: Details) {
  label(c.title)
  label(c.alias, 60, true)
  label(c.note, 400, true)
  return { title: c.title, alias: c.alias, note: c.note }
}
function piece(d: Desk, code: string) {
  asset(code)
  const p = d.pieces.get(code)
  check(p, 'unknown')
  return p
}
function identity(p: Identity) {
  return { code: p.code, name: p.name, group: p.group }
}
export function phase(l: Loan, at: number) {
  if (l.cancelled) return 'cancelled'
  if (!l.out) return at >= l.end ? 'missed' : 'held'
  if (l.items.every((i) => i.back)) return 'closed'
  if (at >= l.end) return 'late'
  return l.items.some((i) => i.back) ? 'partial' : 'out'
}
export type Issue = {
  code: string
  reason: Exclude<Condition, 'ready'> | 'held' | 'out' | 'late'
  id?: number
}
// The index maps a piece to unresolved claims. Never mutate a set shared with an older desk.
function claim(d: Desk, code: string, id: number, add: boolean) {
  const ids = new Set(d.allocations.get(code))
  if (add) ids.add(id)
  else ids.delete(id)
  if (ids.size) d.allocations.set(code, ids)
  else d.allocations.delete(code)
}
export function claims(d: Desk, code: string) {
  return Array.from(d.allocations.get(code) ?? [], (id) => d.loans[id - 1])
}
// A late piece has no trustworthy release time. It blocks even distant successors.
export function availability(
  d: Desk,
  codes: string[],
  start: number,
  end: number,
  at: number,
  exclude?: number,
) {
  const issues: Issue[] = []
  for (const code of codes) {
    const p = piece(d, code)
    if (p.status !== 'ready') issues.push({ code, reason: p.status })
    for (const loan of claims(d, code)) {
      if (!loan.out && loan.end <= at) continue
      const until = loan.out && at >= loan.end ? Infinity : loan.end
      if (loan.id !== exclude && start < until && loan.start < end)
        issues.push({
          code,
          reason: loan.out ? (at >= loan.end ? 'late' : 'out') : 'held',
          id: loan.id,
        })
    }
  }
  return issues
}
export function risks(d: Desk, at: number) {
  return d.loans
    .filter((l) => phase(l, at) === 'held')
    .map((loan) => ({
      loan,
      issues: availability(
        d,
        loan.items.map((i) => i.code),
        loan.start,
        loan.end,
        at,
        loan.id,
      ),
    }))
    .filter((x) => x.issues.length)
    .sort((a, b) => a.loan.start - b.loan.start)
}
function compatible(p: Piece, item: Item, l: Loan) {
  return p.group === item.group && !l.items.some((i) => i.code === p.code)
}
export function candidates(d: Desk, l: Loan, from: string, at: number) {
  const item = l.items.find((i) => i.code === from)
  if (!item || phase(l, at) !== 'held') return []
  return [...d.pieces.values()].filter(
    (p) => compatible(p, item, l) && !availability(d, [p.code], l.start, l.end, at, l.id).length,
  )
}
function execute(d: Desk, c: Command, at: number) {
  check(c && typeof c === 'object')
  switch (c.type) {
    case 'piece':
    case 'edit': {
      exact(c, 'type code name group')
      asset(c.code)
      label(c.name)
      label(c.group, 40)
      const existing = d.pieces.get(c.code)
      check(c.type === 'edit' ? existing : !existing, c.type === 'edit' ? 'unknown' : 'duplicate')
      d.pieces.set(c.code, { ...identity(c), status: existing?.status ?? 'ready' })
      return
    }
    case 'condition': {
      exact(c, 'type code status')
      const p = piece(d, c.code)
      check(conditions.includes(c.status) && p.status !== c.status)
      check(!claims(d, p.code).some((l) => l.out), 'custody')
      d.pieces.set(p.code, { ...p, status: c.status })
      return
    }
    case 'kit': {
      exact(c, 'type id name codes')
      label(c.name)
      distinct(c.codes, (x) => piece(d, x))
      check(c.codes.length, 'size')
      const id = c.id === 0 ? d.kits.length + 1 : c.id
      identifier(id)
      check(c.id === 0 || d.kits[id - 1])
      check(
        !d.kits.some((k) => k.id !== id && k.name.toLowerCase() === c.name.toLowerCase()),
        'duplicate',
      )
      d.kits[id - 1] = { name: c.name, id, codes: [...c.codes] }
      return
    }
    case 'book': {
      exact(c, 'type title alias note start end kits codes')
      const span = windowOf(c, at)
      distinct(c.kits, identifier)
      distinct(c.codes, asset)
      const kits = c.kits.map((id) => {
        const k = d.kits[id - 1]
        check(k, 'unknown')
        return k
      })
      const codes = [...kits.flatMap((k) => k.codes), ...c.codes]
      distinct(codes, asset)
      check(codes.length, 'size')
      check(!availability(d, codes, c.start, c.end, at).length, 'collision')
      check(d.itemCount + codes.length <= 50000, 'full')
      const items = codes.map((code) => ({ ...identity(piece(d, code)), original: code }))
      d.loans.push({ id: d.loans.length + 1, ...details(c), ...span, kits, items })
      d.itemCount += codes.length
      codes.forEach((code) => claim(d, code, d.loans.length, true))
      return
    }
  }
  identifier(c.id)
  const l = d.loans[c.id - 1]
  check(l, 'unknown')
  const codes = l.items.map((i) => i.code)
  const update = (delta: Partial<Loan>) => {
    d.loans[c.id - 1] = { ...l, ...delta }
  }
  if (c.type === 'back') {
    exact(c, 'type id code status')
    const p = piece(d, c.code)
    check(l.out && l.items.some((i) => i.code === c.code && !i.back), 'custody')
    check(['ready', 'service', 'missing', 'lost'].includes(c.status))
    d.pieces.set(c.code, { ...p, status: c.status })
    claim(d, c.code, l.id, false)
    update({
      items: l.items.map((i) => (i.code === c.code ? { ...i, back: { at, status: c.status } } : i)),
    })
    return
  }
  check(!l.cancelled && !l.out, 'locked')
  switch (c.type) {
    case 'details':
      exact(c, 'type id title alias note')
      update(details(c))
      return
    case 'move': {
      exact(c, 'type id start end')
      const span = windowOf(c, at)
      check(!availability(d, codes, c.start, c.end, at, l.id).length, 'collision')
      update(span)
      return
    }
    case 'cancel':
      exact(c, 'type id')
      codes.forEach((code) => claim(d, code, l.id, false))
      update({ cancelled: at })
      return
    case 'swap': {
      exact(c, 'type id from to')
      const item = l.items.find((i) => i.code === c.from),
        p = piece(d, c.to)
      check(item && at < l.end && compatible(p, item, l), 'incompatible')
      check(!availability(d, [p.code], l.start, l.end, at, l.id).length, 'collision')
      claim(d, c.from, l.id, false)
      claim(d, c.to, l.id, true)
      update({
        items: l.items.map((i) => (i === item ? { ...identity(p), original: item.original } : i)),
      })
      return
    }
    case 'out':
      exact(c, 'type id codes')
      check(l.start <= at && at < l.end, 'window')
      distinct(c.codes, asset)
      check(
        codes.length === c.codes.length && codes.every((x) => c.codes.includes(x)),
        'incomplete',
      )
      check(!availability(d, codes, l.start, l.end, at, l.id).length, 'collision')
      update({ out: at })
      return
    default:
      throw new Error('invalid')
  }
}
function append(d: Desk, command: Command, at: number) {
  timestamp(at)
  check(at >= (d.events.at(-1)?.at ?? 0), 'clock')
  check(d.events.length < maxEvents, 'full')
  execute(d, command, at)
  d.events.push({ at, command })
}
export function apply(d: Desk, command: Command, at: number) {
  const next = {
    itemCount: d.itemCount,
    allocations: new Map(d.allocations),
    pieces: new Map(d.pieces),
    kits: d.kits.slice(),
    loans: d.loans.slice(),
    events: d.events.slice(),
  }
  append(next, structuredClone(command), at)
  return next
}
export function replay(events: Entry[]) {
  check(Array.isArray(events) && events.length <= maxEvents)
  const d = empty()
  for (const e of events) {
    exact(e, 'at command')
    append(d, e.command, e.at)
  }
  return d
}
