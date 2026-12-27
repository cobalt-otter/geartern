import { closeSync, lstatSync, mkdirSync, openSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { check, empty } from '../domain/desk.ts'
import { backup, readBackup } from '../domain/files.ts'

type Row = { revision: number; data: string; recovery: string | null }
function inspect(path: string, directory = false) {
  let info
  try {
    info = lstatSync(path)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw e
  }
  check(directory ? info.isDirectory() : info.isFile() && info.nlink === 1, 'unsafe')
  if (process.getuid) check(info.uid === process.getuid() && (info.mode & 0o077) === 0, 'unsafe')
  return true
}
export async function openStore(dir: string) {
  const initial = await backup(empty())
  const path = join(dir, 'geartern.sqlite')
  if (!inspect(dir, true)) mkdirSync(dir, { mode: 0o700 })
  const fresh = !inspect(path)
  for (const suffix of ['-wal', '-shm', '-journal'])
    check(!inspect(path + suffix) || !fresh, 'orphan')
  if (fresh) closeSync(openSync(path, 'wx', 0o600))
  const db = new DatabaseSync(path)
  try {
    db.exec(
      'PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=2500; PRAGMA synchronous=FULL; BEGIN IMMEDIATE',
    )
    const version = db.prepare('PRAGMA user_version').get()!.user_version
    if (version === 0) {
      check(fresh, 'schema')
      check(!db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get(), 'schema')
      db.exec(`CREATE TABLE ledger (
    id INTEGER PRIMARY KEY CHECK(id=1),
    revision INTEGER NOT NULL CHECK(revision>=0),
    data TEXT NOT NULL, recovery TEXT
   ) STRICT; PRAGMA user_version=1`)
      db.prepare('INSERT INTO ledger VALUES(1,0,?,NULL)').run(initial)
    } else check(version === 1, 'schema')
    db.exec('COMMIT')
    check(db.prepare('PRAGMA quick_check').get()!.quick_check === 'ok', 'corrupt')
    const select = db.prepare('SELECT revision,data,recovery FROM ledger WHERE id=1')
    const read = () => {
      const row = select.get() as Row | undefined
      check(row && Number.isSafeInteger(row.revision) && row.revision >= 0, 'corrupt')
      return row
    }
    const row = read()
    await readBackup(row.data)
    if (row.recovery !== null) await readBackup(row.recovery)
    const write = db.prepare(`UPDATE ledger SET
    recovery=CASE WHEN ? THEN data ELSE recovery END,
    data=?,revision=revision+1 WHERE id=1 AND revision=?`)
    const rev = db.prepare('SELECT revision FROM ledger WHERE id=1')
    return {
      read,
      revision: () => rev.get()!.revision,
      commit: (revision: number, data: string, restore: boolean) =>
        check(write.run(Number(restore), data, revision).changes === 1, 'stale'),
      close: () => db.close(),
    }
  } catch (e) {
    db.close()
    throw e
  }
}
