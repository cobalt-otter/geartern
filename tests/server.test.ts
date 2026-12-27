import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { mkdtempSync, rmSync, chmodSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { backup, readBackup } from '../src/domain/files.ts'
import { empty } from '../src/domain/desk.ts'
import { openStore } from '../src/server/store.ts'
import type { TestContext } from 'node:test'

function temp(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'geartern-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
async function launch(t: TestContext, path: string) {
  const child = spawn(process.execPath, ['dist/geartern.mjs'], {
    env: { ...process.env, GEARTERN_DIR: path, GEARTERN_PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const exit = once(child, 'exit')
  const stop = async () => {
    if (child.exitCode === null) child.kill()
    await exit
  }
  t.after(stop)
  let err = ''
  child.stderr.on('data', (chunk) => (err += chunk))
  const lines = createInterface({ input: child.stdout })
  for await (const line of lines) {
    const match = line.match(/http:\/\/127\.0\.0\.1:\d+\/#([a-f0-9]{64})/)
    if (!match) continue
    const base = new URL(match[0]).origin
    const post = (data: unknown, headers: Record<string, string> = {}) =>
      fetch(base + '/api', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: base,
          Authorization: 'Bearer ' + match[1],
          ...headers,
        },
        body: JSON.stringify(data),
      })
    return { base, post, stop }
  }
  throw new Error('No local URL ' + err)
}
test('bundled service refuses cross-origin, unauthenticated, malformed or oversized requests', async (t) => {
  const { base, post } = await launch(t, temp(t))
  const response = await fetch(base)
  assert.ok(response.ok)
  assert.match(response.headers.get('content-security-policy')!, /frame-ancestors 'none'/)
  assert.match(response.headers.get('cache-control')!, /no-store/)
  assert.equal(response.headers.get('set-cookie'), null)
  assert.equal((await fetch(base + '/api')).status, 404)
  const read = { op: 'read' }
  for (const headers of Array.of<Record<string, string>>(
    { Origin: 'null' },
    { Origin: 'https://elsewhere.invalid' },
    { Authorization: '' },
    { 'Sec-Fetch-Site': 'cross-site' },
  )) {
    assert.equal((await post(read, headers)).status, 403)
  }
  assert.equal((await post(read, { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await post({ ...read, extra: true })).status, 400)
  assert.equal((await post({ op: 'write', revision: 0, command: { type: 'sample' } })).status, 400)
  assert.equal(
    (await post({ op: 'write', revision: 0, command: { type: 'cancel', id: Infinity } })).status,
    400,
  )
  assert.equal((await post('x'.repeat(9 * 1024 * 1024))).status, 413)
  assert.equal((await post(read)).status, 200)
})
test('empty startup, compare-and-swap from concurrent tabs, restart, protected restore and rollback snapshot', async (t) => {
  const dir = temp(t)
  const a = await launch(t, dir)
  const start = await (await a.post({ op: 'read' })).json()
  assert.equal(start.revision, 0)
  assert.equal((await readBackup(start.data)).events.length, 0)
  const cmd = { op: 'seed', revision: 0 }
  const writes = await Promise.all([a.post(cmd), a.post(cmd)])
  assert.deepEqual(writes.map((r) => r.status).sort(), [200, 409])
  const data = (await writes.find((r) => r.ok)!.json()).data
  const d = await readBackup(data)
  assert.equal(d.loans.length, 4)
  assert.equal((await a.post({ ...cmd, revision: 1 })).status, 400)
  await a.stop()
  const b = await launch(t, dir)
  const persisted = await (await b.post({ op: 'read' })).json()
  assert.equal(persisted.data, data)
  assert.equal(persisted.revision, 1)
  assert.equal((await b.post({ op: 'restore', revision: 1, data: data.slice(1) })).status, 400)
  assert.equal(
    (await b.post({ op: 'restore', revision: 1, data: await backup(empty()) })).status,
    200,
  )
  assert.equal((await b.post(cmd)).status, 409)
  assert.equal((await (await b.post({ op: 'recovery' })).json()).data, data)
  assert.equal((await (await b.post({ op: 'revision' })).json()).revision, 2)
  const command = { type: 'piece', code: 'HI-01', group: 'Test', name: 'Lamp' }
  assert.equal((await b.post({ op: 'write', revision: 2, command })).status, 200)
  const latest = await (await b.post({ op: 'read' })).json()
  assert.equal((await readBackup(latest.data)).pieces.size, 1)
  assert.equal(latest.revision, 3)
  if (process.platform !== 'win32')
    assert.equal(statSync(join(dir, 'geartern.sqlite')).mode & 0o777, 0o600)
})
test('migration accepts only a new empty store and refuses unknown, unversioned or corrupted data', async (t) => {
  const dir = temp(t)
  const name = join(dir, 'geartern.sqlite')
  const store = await openStore(dir)
  store.close()
  const db = new DatabaseSync(name)
  assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 1)
  db.exec('PRAGMA user_version=9')
  await assert.rejects(openStore(dir))
  db.exec('PRAGMA user_version=0')
  await assert.rejects(openStore(dir))
  db.exec("PRAGMA user_version=1;UPDATE ledger SET data='{}'")
  await assert.rejects(openStore(dir))
  assert.equal(db.prepare('SELECT data FROM ledger').get()?.data, '{}')
  db.close()
})
test(
  'refuses permissive local stores and symlinks without changing them',
  { skip: process.platform === 'win32' },
  async (t) => {
    const dir = temp(t),
      name = join(dir, 'geartern.sqlite')
    chmodSync(dir, 0o755)
    await assert.rejects(openStore(dir))
    chmodSync(dir, 0o700)
    writeFileSync(join(dir, 'elsewhere'), '')
    symlinkSync('elsewhere', name)
    await assert.rejects(openStore(dir))
    assert.equal(statSync(name).size, 0)
  },
)

test('existing truncated database is not silently replaced by an empty workstation', async (t) => {
  const dir = temp(t)
  const name = join(dir, 'geartern.sqlite')
  writeFileSync(name, '', { mode: 0o600 })
  await assert.rejects(openStore(dir))
  assert.equal(statSync(name).size, 0)
})
test('an orphaned journal cannot silently become part of a fresh database', async (t) => {
  const dir = temp(t)
  const name = join(dir, 'geartern.sqlite-journal')
  writeFileSync(name, 'synthetic', { mode: 0o600 })
  await assert.rejects(openStore(dir))
  assert.equal(statSync(name).size, 9)
})
test('conflicting host header is refused on the local document route', async (t) => {
  const { base } = await launch(t, temp(t))
  const { get } = await import('node:http')
  const req = get(base, { headers: { Host: 'example.invalid' } })
  const [response] = await once(req, 'response')
  assert.equal(response.statusCode, 403)
  response.resume()
})
