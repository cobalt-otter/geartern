import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { apply, check, exact, maxBytes } from '../domain/desk.ts'
import { backup, readBackup } from '../domain/files.ts'
import { sample } from '../domain/sample.ts'
import { openStore } from './store.ts'
declare const HTML: string
declare const POLICY: string

const token = randomBytes(32).toString('hex')
const secret = Buffer.from('Bearer ' + token)
const limit = maxBytes * 2 + 1024
const port = Number(process.env.GEARTERN_PORT ?? 0)
const dir = resolve(process.env.GEARTERN_DIR ?? join(homedir(), '.geartern'))
process.umask(0o077)

async function serve() {
  check(Number.isInteger(port) && port >= 0 && port <= 65535, 'port')
  const db = await openStore(dir)
  let host = ''
  async function api(body: string) {
    const input = JSON.parse(body)
    check(input && typeof input === 'object')
    if (input.op === 'revision') {
      exact(input, 'op')
      return { revision: db.revision() }
    }
    const { revision, data, recovery } = db.read()
    if (input.op === 'read' || input.op === 'recovery') {
      exact(input, 'op')
      return {
        revision,
        data: input.op === 'read' ? data : recovery,
        hasRecovery: recovery !== null,
      }
    }
    check(Number.isSafeInteger(input.revision))
    check(input.revision === revision, 'stale')
    const current = await readBackup(data)
    const now = Date.now()
    let next
    switch (input.op) {
      case 'write':
        exact(input, 'op revision command')
        next = apply(current, input.command, now)
        break
      case 'restore':
        exact(input, 'op revision data')
        next = await readBackup(input.data, now)
        break
      case 'seed':
        exact(input, 'op revision')
        check(current.events.length === 0)
        next = sample(now)
        break
      default:
        throw new Error('invalid')
    }
    const encoded = await backup(next)
    // Re-check inside the SQL update: another tab or process can win during either await.
    db.commit(revision, encoded, input.op === 'restore')
    return {
      revision: revision + 1,
      data: encoded,
      hasRecovery: input.op === 'restore' || recovery !== null,
    }
  }
  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Security-Policy', POLICY + "; frame-ancestors 'none'")
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=()')
    function reply(status: number, data: unknown = null) {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(data))
    }
    const h = req.headers
    if (
      h.host !== host ||
      req.rawHeaders.filter((key, i) => i % 2 === 0 && key.toLowerCase() === 'host').length !== 1
    )
      return reply(403)
    if (req.url === '/' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(HTML)
      return
    }
    if (req.url !== '/api' || req.method !== 'POST') return reply(404)
    const provided = Buffer.from(h.authorization ?? '')
    if (
      h.origin !== `http://${host}` ||
      (h['sec-fetch-site'] && h['sec-fetch-site'] !== 'same-origin') ||
      provided.length !== secret.length ||
      !timingSafeEqual(provided, secret)
    )
      return reply(403)
    if (h['content-type'] !== 'application/json' || h['content-encoding']) return reply(415)
    if (Number(h['content-length']) > limit) {
      req.resume()
      return reply(413)
    }
    const parts: Buffer[] = []
    let size = 0
    for await (const part of req) {
      size += part.length
      if (size > limit) return reply(413)
      parts.push(part)
    }
    try {
      const body = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts))
      reply(200, await api(body))
    } catch (e) {
      const message = e instanceof Error ? e.message : ''
      if (message === 'stale') return reply(409, { error: 'stale' })
      if ((e as NodeJS.ErrnoException).code === 'ERR_SQLITE_ERROR')
        return reply(500, { error: 'storage' })
      const allowed = [
        'collision',
        'unknown',
        'custody',
        'clock',
        'code',
        'locked',
        'size',
        'window',
        'duplicate',
        'full',
        'incomplete',
        'incompatible',
      ]
      reply(400, { error: allowed.includes(message) ? message : 'invalid' })
    }
  }
  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, (req, res) => {
    handle(req, res).catch(() => res.destroy())
  })
  server.once('error', () => {
    db.close()
    console.error('Cannot open the loopback port.')
    process.exitCode = 1
  })
  server.listen(port, '127.0.0.1', () => {
    const address = server.address()
    check(address && typeof address === 'object')
    host = '127.0.0.1:' + address.port
    console.log(
      'GearTern 0.1.0 · Open this private link on this workstation. Keep it secret. Ctrl+C to stop.',
    )
    console.log(`http://${host}/#${token}`)
  })
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => server.close(() => db.close()))
}
serve().catch(() => {
  console.error(
    'GearTern could not start. Check the port, private data directory, permissions, database version and integrity. Keep the original files for recovery.',
  )
  process.exitCode = 1
})
