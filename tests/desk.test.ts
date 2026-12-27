import test from 'node:test'
import assert from 'node:assert/strict'
import {
  apply,
  availability,
  candidates,
  empty,
  phase,
  risks,
  type Desk,
  type Command,
} from '../src/domain/desk.ts'
import { sample } from '../src/domain/sample.ts'
import { backup, readBackup, report } from '../src/domain/files.ts'

const now = Date.UTC(2027, 4, 6, 12),
  min = 60000
function add(d: Desk, command: Command, at = now) {
  return apply(d, command, at)
}
function stock() {
  let d = empty()
  for (const code of ['A', 'B', 'C', 'D', 'E', 'F'])
    d = add(d, { type: 'piece', code, name: code, group: code === 'F' ? 'Lamp' : 'Audio' })
  d = add(d, { type: 'kit', id: 0, name: 'Field', codes: ['A', 'B'] })
  return add(d, { type: 'kit', id: 0, name: 'Studio', codes: ['B', 'C'] })
}
const book = (codes: string[] = [], s = 0, e = 5, kits: number[] = []): Command => ({
  type: 'book',
  title: 'Day',
  alias: 'Private group',
  note: 'Confidential',
  codes,
  kits,
  start: now + s * min,
  end: now + e * min,
})
test('snapshot preserves historical selection and rejects duplicate and colliding components atomically', () => {
  let d = stock()
  assert.throws(() => add(d, book([], 0, 5, [1, 2])), /duplicate/)
  d = add(d, book([], 0, 5, [1]))
  d = add(d, { type: 'kit', id: 1, name: 'Edited', codes: ['D'] })
  assert.deepEqual(
    d.loans[0].items.map((i) => i.code),
    ['A', 'B'],
  )
  assert.equal(d.loans[0].kits[0].name, 'Field')
  assert.throws(() => add(d, book(['D'], 4, 6, [2])), /collision/)
  assert.deepEqual(availability(d, ['D', 'B'], now, now + min, now), [
    { code: 'B', reason: 'held', id: 1 },
  ])
  assert.equal(d.loans.length, 1)
  assert.equal(add(d, book([], 5, 9, [2])).loans.length, 2)
})
test('generated reservations agree with a discrete minute-by-piece occupancy oracle', () => {
  let seed = 274,
    d = stock()
  const random = (n: number) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n
  const occupied = new Set<string>()
  for (let i = 0; i < 600; i++) {
    const start = random(250),
      end = start + 1 + random(13)
    const selection = [['A', 'B'], ['B', 'C'], ['C'], ['D', 'A'], ['B', 'E', 'D']][random(5)]
    const cells = selection.flatMap((c) =>
      Array.from({ length: end - start }, (_, j) => c + String(j + start)),
    )
    const request =
      selection.length === 2 && selection[1] !== 'A'
        ? book([], start, end, [selection[0] === 'A' ? 1 : 2])
        : book(selection, start, end)
    if (cells.some((x) => occupied.has(x))) assert.throws(() => add(d, request), /collision/)
    else {
      d = add(d, request)
      cells.forEach((x) => occupied.add(x))
    }
  }
  assert.ok(d.loans.length > 30)
})
test('pickup is exact, unique and inside its window, expired holds can be rescheduled or cancelled', () => {
  const d = add(stock(), book(['A', 'B'], 1, 3))
  const pick = { type: 'out', id: 1, codes: ['B', 'A'] } as const
  assert.throws(() => add(d, { ...pick, codes: [...pick.codes] }), /window/)
  for (const codes of [['A'], ['A', 'A'], ['A', 'C']])
    assert.throws(() => add(d, { type: 'out', id: 1, codes }, now + min))
  assert.equal(phase(d.loans[0], now + 3 * min), 'missed')
  assert.throws(() => add(d, { ...pick, codes: [...pick.codes] }, now + 3 * min), /window/)
  const moved = add(
    d,
    { type: 'move', id: 1, start: now + 4 * min, end: now + 5 * min },
    now + 3 * min,
  )
  assert.throws(
    () =>
      add(
        add(moved, book(['A'], 6, 7), now + 3 * min),
        { type: 'move', id: 1, start: now + 4 * min, end: now + 7 * min },
        now + 3 * min,
      ),
    /collision/,
  )
  assert.equal(
    phase(add(moved, { type: 'cancel', id: 1 }, now + 4 * min).loans[0], now + 4 * min),
    'cancelled',
  )
})
test('partial returns release only settled pieces and late custody threatens each successor', () => {
  let d = add(stock(), book(['A', 'B']))
  d = add(d, book(['A', 'B'], 5, 10))
  d = add(d, book(['A'], 10, 20))
  d = add(d, { type: 'out', id: 1, codes: ['B', 'A'] })
  assert.throws(() => add(d, { type: 'condition', code: 'B', status: 'lost' }), /custody/)
  assert.throws(() => add(d, { type: 'cancel', id: 1 }))
  d = add(d, { type: 'back', id: 1, code: 'B', status: 'ready' })
  assert.throws(() => add(d, { type: 'back', id: 1, code: 'B', status: 'missing' }))
  assert.doesNotThrow(() => add(d, book(['B'], 1, 3)))
  assert.equal(phase(d.loans[0], now), 'partial')
  assert.deepEqual(risks(d, now), [])
  const t = now + 5 * min
  assert.equal(phase(d.loans[0], t), 'late')
  assert.deepEqual(
    risks(d, t).map((x) => [x.loan.id, x.issues]),
    [
      [2, [{ code: 'A', reason: 'late', id: 1 }]],
      [3, [{ code: 'A', reason: 'late', id: 1 }]],
    ],
  )
  assert.throws(() => add(d, { type: 'out', id: 2, codes: ['A', 'B'] }, t), /collision/)
  assert.throws(() => add(d, book(['A'], 20, 21), t), /collision/)
  d = add(d, { type: 'back', id: 1, code: 'A', status: 'lost' }, t)
  assert.equal(phase(d.loans[0], t), 'closed')
  assert.equal(risks(d, t)[0].issues[0].reason, 'lost')
  d = add(d, { type: 'condition', status: 'ready', code: 'A' }, t)
  assert.equal(risks(d, t).length, 0)
})
test('substitutions require a compatible unreserved and serviceable replacement for the entire booking', () => {
  let d = add(stock(), book(['A', 'B'], 2, 8))
  d = add(d, book(['C'], 7, 10))
  d = add(d, { type: 'condition', code: 'D', status: 'retired' })
  d = add(d, { type: 'condition', code: 'B', status: 'service' })
  assert.deepEqual(
    candidates(d, d.loans[0], 'B', now).map((p) => p.code),
    ['E'],
  )
  for (const to of ['A', 'B', 'C', 'D', 'F'])
    assert.throws(() => add(d, { type: 'swap', id: 1, from: 'B', to }))
  const revised = add(d, { type: 'swap', id: 1, from: 'B', to: 'E' })
  assert.equal(risks(revised, now).length, 0)
  assert.equal(revised.loans[0].items[1].original, 'B')
  assert.equal(d.loans[0].items[1].code, 'B')
})
test('strict command boundary rejects unexpected fields, invalid dates, duplicate codes and inherited object keys', () => {
  const d = stock()
  for (const cmd of [
    { ...book(['A']), unexpected: 1 },
    { ...book(['A']), end: Infinity },
    book(['A'], 1, 1),
    book(['A'], 0, -1),
    book(['A', 'A']),
    book(['__proto__']),
    { type: 'piece', name: 'Hi', code: 'A', group: 'A' },
    { type: 'piece', code: 'a', name: 'A', group: 'A' },
    { type: 'toString' },
    { type: 'condition', code: 'A', status: 'fine' },
    null,
  ]) {
    assert.throws(() => add(d, cmd as Command))
  }
})
test('photography sample has an open return, damaged microphone with one alternative, and a genuine cable gap', () => {
  const d = sample(now)
  assert.equal(phase(d.loans[0], now), 'partial')
  const [{ loan, issues }] = risks(d, now)
  assert.deepEqual(
    issues.map((x) => x.reason),
    ['service', 'missing'],
  )
  assert.deepEqual(
    issues.map((x) => candidates(d, loan, x.code, now).length),
    [1, 0],
  )
})
test('backup round-trip preserves history. Reject corruption, extra fields, duplicate keys and impossible replay even with a fresh checksum', async () => {
  const d = sample(now),
    data = await backup(d)
  assert.deepEqual(await readBackup(data, now), d)
  for (const invalid of [
    data.replace('MIC', 'MIX'),
    data.replace('{', '{"version":1,'),
    data.replace('{', '{"unknown":1,'),
    JSON.stringify({ ...JSON.parse(data), version: 2 }),
    data.slice(0, -3),
  ]) {
    await assert.rejects(readBackup(invalid, now))
  }
  await assert.rejects(readBackup(await backup({ ...d, events: [...d.events, d.events[0]] }), now))
  await assert.rejects(readBackup(data, now - 600000))
})
test('spreadsheet report uses quoted escaped fields and keeps borrower, title and notes private', () => {
  const d = add(
    add(stock(), { type: 'edit', code: 'A', name: '=1+2,"X"', group: 'Audio' }),
    book(['A']),
  )
  const csv = report(d, now)
  assert.ok(csv.includes(`"'=1+2,""X"""`))
  assert.doesNotMatch(csv, /Private group|Confidential|Day/)
  assert.ok(csv.includes('2027-05-06T12:05:00.000Z'))
})
test('expanded kit references are bounded even for compact inputs', () => {
  const base = stock()
  const d = { ...base, itemCount: 50000 }
  assert.throws(() => add(d, book([], 0, 5, [1])), /full/)
})
test('preserves capacity to close every open loan even at the event and byte limits', async () => {
  const out = add(add(stock(), book(['A', 'B'])), { type: 'out', id: 1, codes: ['A', 'B'] })
  const entry = {
    at: now,
    command: { type: 'edit', code: 'C', name: 'Lamp', group: 'Audio' } as Command,
  }
  const almostFull = {
    ...out,
    events: [...out.events, ...Array(19998 - out.events.length).fill(entry)],
  }
  await assert.doesNotReject(backup(almostFull))
  await assert.rejects(backup(add(almostFull, entry.command)), /full/)
  const back = add(almostFull, { type: 'back', id: 1, code: 'A', status: 'service' })
  const closed = add(back, { type: 'back', id: 1, code: 'B', status: 'missing' })
  await assert.doesNotReject(backup(closed))
  const long = { at: now, command: { ...entry.command, name: '灯'.repeat(80) } }
  const cost = Buffer.byteLength(JSON.stringify(long)) + 1
  const count = Math.floor((4 * 1024 * 1024 - Buffer.byteLength(await backup(out))) / cost)
  const nearLimit = { ...out, events: [...out.events, ...Array(count).fill(long)] }
  while (Buffer.byteLength(JSON.stringify(nearLimit.events)) < 4 * 1024 * 1024 - 370)
    nearLimit.events.push(entry)
  await assert.rejects(backup(nearLimit), /full/)
})
