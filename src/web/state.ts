import { apply, check, empty, type Command } from '../domain/desk.ts'
import { backup, readBackup } from '../domain/files.ts'
import { sample } from '../domain/sample.ts'

declare const DEMO: boolean
export const demo = DEMO
export const ui = {
  zh: false,
  page: 'counter',
  offset: 0,
  desk: empty(),
  revision: 0,
  recovery: false,
  stale: false,
  busy: false,
}
export const now = () => Date.now() + ui.offset
export const t = (en: string, zh: string) => (ui.zh ? zh : en)
export const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
export const time = (at: number) =>
  new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
export const differentYears = (a: number, b: number) =>
  new Date(a).getFullYear() !== new Date(b).getFullYear()
export function date(at: number, full = false, showYear = false) {
  return new Date(at).toLocaleDateString(t('en-US', 'zh-CN'), {
    month: 'short',
    day: 'numeric',
    year: full || showYear || differentYears(at, now()) ? 'numeric' : undefined,
    weekday: full ? 'short' : undefined,
  })
}
export const stamp = (at: number, showYear = false) => date(at, false, showYear) + ' · ' + time(at)
export function range(start: number, end: number, showYear = false) {
  const years = showYear || differentYears(start, end)
  const sameDay = new Date(start).toDateString() === new Date(end).toDateString()
  return stamp(start, years) + ' – ' + (sameDay ? time(end) : stamp(end, years))
}
export function local(at: number) {
  return new Date(at - new Date(at).getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
export function instant(value: string) {
  const at = new Date(value).getTime()
  check(Number.isFinite(at) && local(at) === value, 'clock')
  // Reject both occurrences of a repeated wall time; there is no offset picker.
  const delta =
    (new Date(at + 86400000).getTimezoneOffset() - new Date(at).getTimezoneOffset()) * 60000
  check(delta <= 0 || local(at + delta) !== value, 'clock')
  return at
}
let key = ''
// A hash-only navigation does not reload the script. Scrub the address synchronously,
// and change the in-memory credential only after a successful authenticated read.
export function consumeLink() {
  const candidate = location.hash.slice(1)
  if (location.hash) history.replaceState(null, '', location.pathname)
  return candidate
}
export async function connect(candidate: string) {
  if (key && key === candidate) return false
  await accept(await api('read', {}, candidate))
  key = candidate
  return true
}
type Payload = { revision: number; data: string; hasRecovery: boolean }
export async function api(op: string, extra: object = {}, credential = key): Promise<Payload> {
  if (DEMO) throw Error('access')
  check(/^[0-9a-f]{64}$/.test(credential), 'access')
  const response = await fetch('/api', {
    method: 'POST',
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + credential },
    body: JSON.stringify({ op, ...extra }),
  })
  if (response.status === 403) throw Error('access')
  if (response.status === 409) {
    ui.stale = true
    throw Error('stale')
  }
  const payload = await response.json()
  if (!response.ok) throw Error(payload?.error ?? 'invalid')
  return payload
}
async function accept(payload: Payload) {
  ui.desk = await readBackup(payload.data)
  ui.revision = payload.revision
  ui.recovery = payload.hasRecovery
  ui.stale = false
}
export async function load() {
  if (DEMO) {
    ui.offset = 0
    ui.desk = sample(now())
  } else await accept(await api('read'))
}
export async function write(command: Command) {
  check(!ui.stale, 'stale')
  if (DEMO) {
    const next = apply(ui.desk, command, now())
    await backup(next)
    ui.desk = next
  } else await accept(await api('write', { revision: ui.revision, command }))
}
export async function restore(data: string) {
  if (DEMO) {
    ui.desk = await readBackup(data)
    ui.offset = Math.max(0, (ui.desk.events.at(-1)?.at ?? 0) - Date.now())
  } else await accept(await api('restore', { revision: ui.revision, data }))
}
export async function seed() {
  if (DEMO) await load()
  else await accept(await api('seed', { revision: ui.revision }))
}
