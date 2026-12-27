import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('each standalone output carries the project license and omits build paths', () => {
  const license = readFileSync('LICENSE', 'utf8').trim()
  for (const name of ['dist/geartern.mjs', 'site/index.html', 'portable/geartern.html']) {
    const artifact = readFileSync(name, 'utf8')
    assert.ok(artifact.includes(license), name)
    assert.ok(!artifact.includes(process.cwd()), name)
  }
})
