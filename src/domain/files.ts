import { check, exact, maxBytes, maxEvents, phase, replay, type Desk, type Entry } from './desk.ts'

const encode = (text: string) => new TextEncoder().encode(text)
async function seal(events: Entry[]) {
  const payload = { format: 'geartern', version: 1, events }
  const digest = await crypto.subtle.digest('SHA-256', encode(JSON.stringify(payload)))
  const sha256 = Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, '0')).join('')
  const text = JSON.stringify({ ...payload, sha256 })
  return text
}
// A back command with a 32-byte code and the longest allowed outcome fits in
// 119 bytes including the comma. Never spend the last return or cancellation.
function capacity(d: Desk, text: string) {
  const reserved = d.loans.reduce(
    (n, l) => n + (l.cancelled ? 0 : l.out ? l.items.filter((i) => !i.back).length : 1),
    0,
  )
  check(
    d.events.length + reserved <= maxEvents && encode(text).length + 128 * reserved <= maxBytes,
    'full',
  )
}
export async function backup(d: Desk) {
  const text = await seal(d.events)
  capacity(d, text)
  return text
}
// Canonical compact encoding also rules out duplicate fields, lossy numbers and hidden data.
export async function readBackup(text: string, now = Infinity) {
  check(typeof text === 'string' && encode(text).length <= maxBytes, 'full')
  const data = JSON.parse(text)
  exact(data, 'format version events sha256')
  check(data.format === 'geartern' && data.version === 1 && Array.isArray(data.events))
  check((await seal(data.events)) === text)
  check((data.events.at(-1)?.at ?? 0) <= now, 'clock')
  const desk = replay(data.events)
  capacity(desk, text)
  return desk
}

function cell(v: string | number) {
  let value = String(v)
  if (/^[\s\p{Cf}]*[=+@\-＝＋＠－]/u.test(value)) value = "'" + value
  return '"' + value.replaceAll('"', '""') + '"'
}
const utc = (n?: number) => (n ? new Date(n).toISOString() : '')
// Deliberately exclude all free-form booking data, including project names.
export function report(d: Desk, now: number) {
  const rows: (string | number)[][] = [
    [
      'booking',
      'phase',
      'start_utc',
      'due_utc',
      'code',
      'item',
      'original_code',
      'out_utc',
      'resolved_utc',
      'resolution',
    ],
  ]
  for (const l of d.loans)
    for (const i of l.items) {
      rows.push([
        l.id,
        phase(l, now),
        utc(l.start),
        utc(l.end),
        i.code,
        i.name,
        i.original,
        utc(l.out),
        utc(i.back?.at),
        i.back?.status ?? '',
      ])
    }
  return '\ufeff' + rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
}
