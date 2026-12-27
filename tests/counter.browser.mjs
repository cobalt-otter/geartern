import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { AxeBuilder } from '@axe-core/playwright'
import { pathToFileURL } from 'node:url'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { once } from 'node:events'

const offline = pathToFileURL(resolve('portable/geartern.html')).href
const button = (p, name) => p.getByRole('button', { name, exact: true })
const click = (p, name) => button(p, name).click()
const dialog = (p) => p.getByRole('dialog')
const fill = (p, name, value) => p.getByLabel(name, { exact: true }).fill(value)
async function file(p, name) {
  const event = p.waitForEvent('download')
  await click(p, name)
  return readFile(await (await event).path())
}
async function setup(t, settings = {}) {
  const browser = await chromium.launch({ args: ['--disable-background-networking'] })
  const ctx = await browser.newContext(settings)
  const p = await ctx.newPage()
  p.setDefaultTimeout(3000)
  const errors = []
  ctx.on('page', (q) => q.on('pageerror', (e) => errors.push(e.message)))
  p.on('pageerror', (e) => errors.push(e.message))
  const traffic = []
  ctx.on('request', (r) => {
    if (/^https?:/.test(r.url())) traffic.push(r.url())
  })
  await ctx.route(/^https?:\/\//, (route) =>
    new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
  )
  t.after(async () => {
    await browser.close()
    assert.deepEqual(errors, [])
  })
  return { ctx, p, traffic }
}
async function scan(p, code) {
  const input = p.getByRole('textbox', { name: 'Scan asset code' })
  await input.fill(code)
  await input.press('Enter')
}
async function layout(p) {
  assert.ok(
    await p.evaluate(
      () =>
        document.documentElement.scrollWidth <= window.innerWidth &&
        [...document.querySelectorAll('dialog[open]')].every(
          (el) => el.scrollWidth <= el.clientWidth + 1,
        ),
    ),
  )
}
test('offline counter repairs an at-risk pickup, scans both ways and restores a downloaded backup', async (t) => {
  const { p, traffic } = await setup(t, { offline: true })
  await p.goto(offline)
  await click(p, 'Return pieces')
  await scan(p, 'BAT-01')
  await click(p, 'Record return')
  await click(p, 'Close')
  await click(p, 'Swap MIC-01')
  await click(p, 'Confirm swap')
  await click(p, 'Review CBL-01')
  await dialog(p).getByRole('combobox', { name: 'Condition', exact: true }).selectOption('ready')
  await click(p, 'Save condition')
  assert.match(await p.locator('main').innerText(), /No pickups at risk/)
  await click(p, 'Open Night market')
  await click(p, 'Jump to pickup')
  for (const code of ['CAM-01', 'MIC-02', 'CBL-01']) await scan(p, code)
  await scan(p, 'MIC-02')
  assert.ok(await button(p, 'Check out all').isDisabled())
  await scan(p, 'BAT-01')
  await click(p, 'Check out all')
  await dialog(p).getByText('Checked out', { exact: true }).first().waitFor()
  await click(p, 'Close')
  await click(p, 'Records')
  const csv = (await file(p, 'Export CSV')).toString()
  assert.match(csv, /MIC-02/)
  assert.doesNotMatch(csv, /Night market/)
  const data = await file(p, 'Download backup')
  await click(p, 'Reset demo')
  await click(p, 'Reset this tab')
  await click(p, 'Records')
  await p
    .locator('input[type=file]')
    .setInputFiles({ name: 'copy.json', mimeType: 'application/json', buffer: data })
  await click(p, 'Replace ledger')
  await click(p, 'Bookings')
  await click(p, 'Open Night market')
  assert.match(await dialog(p).innerText(), /MIC-01 → MIC-02/)
  assert.deepEqual(traffic, [])
})
test('portable and relative site are identical and usable on a phone in Chinese', async (t) => {
  assert.ok((await readFile('site/index.html')).equals(await readFile('portable/geartern.html')))
  const { p, traffic } = await setup(t, {
    offline: true,
    viewport: { width: 365, height: 820 },
    isMobile: true,
  })
  await p.goto(pathToFileURL(resolve('site/index.html')).href)
  await click(p, '中文')
  await layout(p)
  await click(p, '操作指南')
  await layout(p)
  await click(p, '关闭')
  await click(p, '替换 MIC-01')
  await layout(p)
  await click(p, '确认替换')
  await click(p, '设备')
  await click(p, '添加设备')
  await layout(p)
  await fill(p, '资产编号', 'LAMP-55')
  await fill(p, '名称', '测试灯')
  await fill(p, '替换组', '灯光')
  await click(p, '保存设备')
  assert.match(await p.locator('main').innerText(), /测试灯/)
  await click(p, '套件')
  await click(p, '新建套件')
  await layout(p)
  await click(p, '关闭')
  await click(p, '预约')
  await click(p, '新建预约')
  await layout(p)
  await click(p, '关闭')
  await click(p, '记录')
  await layout(p)
  assert.deepEqual(traffic, [])
})
async function server(t) {
  const dir = await mkdtemp(join(tmpdir(), 'geartern-browser-'))
  const child = spawn(process.execPath, ['dist/geartern.mjs'], {
    env: { ...process.env, GEARTERN_DIR: dir, GEARTERN_PORT: '0' },
  })
  const exit = once(child, 'exit')
  t.after(async () => {
    child.kill()
    await exit
    await rm(dir, { recursive: true, force: true })
  })
  for await (const line of createInterface({ input: child.stdout }))
    if (line.startsWith('http://')) return line
  throw Error('No private startup link')
}
test('local counter starts empty, protects older forms and verifies actual exports and restore', async (t) => {
  const url = await server(t)
  const { p, ctx, traffic } = await setup(t)
  await p.goto(url)
  await button(p, 'Load example').waitFor()
  assert.ok(!p.url().includes('#'))
  const other = await ctx.newPage()
  other.setDefaultTimeout(4000)
  await other.goto(url)
  await click(other, 'Add piece')
  await fill(other, 'Asset code', 'OLD-01')
  await fill(other, 'Name', 'Old draft')
  await fill(other, 'Replacement group', 'Lens')
  await click(p, 'Load example')
  await click(p, 'Add example data')
  await button(p, 'Swap MIC-01').waitFor()
  await click(other, 'Save piece')
  await other
    .getByText(/changed in another tab/)
    .first()
    .waitFor()
  await click(other, 'Reload ledger')
  await button(other, 'Swap MIC-01').waitFor()
  await click(p, 'Records')
  const original = await file(p, 'Download backup')
  await click(p, 'Counter')
  await click(p, 'Swap MIC-01')
  await click(p, 'Confirm swap')
  await click(p, 'Records')
  const edited = await file(p, 'Download backup')
  assert.ok(!edited.equals(original))
  await p
    .locator('input[type=file]')
    .setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: original })
  await click(p, 'Replace ledger')
  assert.ok((await file(p, 'Download previous ledger')).equals(edited))
  assert.ok((await file(p, 'Download backup')).equals(original))
  assert.ok(traffic.every((u) => u.startsWith(new URL(url).origin + '/')))
})
test('demo counter has no serious or critical automated accessibility issues', async (t) => {
  const { p } = await setup(t, { offline: true })
  await p.goto(offline)
  await button(p, 'New booking').waitFor()
  const { violations } = await new AxeBuilder({ page: p })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze()
  assert.deepEqual(
    violations
      .filter((v) => ['critical', 'serious'].includes(v.impact))
      .map((v) => [v.id, v.nodes.map((n) => n.target)]),
    [],
  )
})
test('from empty store to two kits sharing a piece, collision preview, private slip and partial return', async (t) => {
  const url = await server(t)
  const { p } = await setup(t)
  await p.goto(url)
  await click(p, 'Equipment')
  for (const code of ['AM-01', 'AM-02']) {
    await click(p, 'Add piece')
    await fill(p, 'Asset code', code)
    await fill(p, 'Name', '=Demo,"Lamp"')
    await fill(p, 'Replacement group', 'Lighting')
    await click(p, 'Save piece')
    await p.getByRole('button', { name: 'Open ' + code }).waitFor()
  }
  await click(p, 'Kits')
  await click(p, 'New kit')
  await fill(p, 'Kit name', 'Pair')
  await p.getByRole('checkbox', { name: /AM-01/ }).check()
  await p.getByRole('checkbox', { name: /AM-02/ }).check()
  await click(p, 'Save kit')
  await click(p, 'New kit')
  await fill(p, 'Kit name', 'Single')
  await p.getByRole('checkbox', { name: /AM-02/ }).check()
  await click(p, 'Save kit')
  await click(p, 'Bookings')
  await click(p, 'New booking')
  await fill(p, 'Booking title', '<b>Private shoot</b>')
  await dialog(p).getByText('Private details (optional)').click()
  await fill(p, 'Borrower alias', 'Private alias')
  await fill(p, 'Desk note', 'Confidential')
  await p.getByRole('checkbox', { name: /Pair/ }).check()
  await p.getByRole('checkbox', { name: /Single/ }).check()
  await p.getByText(/Selected twice.*AM-02/).waitFor()
  await p.getByRole('checkbox', { name: /Single/ }).uncheck()
  await click(p, 'Reserve all')
  await dialog(p)
    .getByRole('heading', { name: /<b>Private shoot<\/b>/ })
    .waitFor()
  await click(p, 'Close')
  await click(p, 'New booking')
  await p.getByRole('checkbox', { name: /Single/ }).check()
  assert.match(await dialog(p).innerText(), /AM-02 · Reserved #001/)
  await click(p, 'Close')
  await click(p, 'Open <b>Private shoot</b>')
  for (const label of await dialog(p).getByRole('checkbox').all()) await label.check()
  await click(p, 'Check out all')
  await dialog(p).getByRole('button', { name: 'Return AM-01', exact: true }).first().click()
  await dialog(p).getByRole('combobox', { name: 'Condition' }).selectOption('service')
  await click(p, 'Record return')
  await dialog(p).getByText('Partial return', { exact: true }).waitFor()
  await dialog(p).getByText('Private details', { exact: true }).click()
  const printed = await printSlip(p, 'Print slip')
  assert.ok(printed.visible)
  assert.match(printed.text, /AM-01/)
  assert.doesNotMatch(printed.text, /Private|Confidential/)
  await click(p, 'Close')
  await click(p, 'Records')
  const csv = (await file(p, 'Export CSV')).toString()
  assert.ok(csv.includes(`"'=Demo,""Lamp"""`))
  assert.doesNotMatch(csv, /Private|Confidential/)
})
test('manual swap is accessible during pickup and ambiguous local times cannot be booked', async (t) => {
  const { p } = await setup(t, { offline: true, timezoneId: 'America/New_York' })
  await p.clock.setFixedTime(new Date('2026-01-01T09:00:00Z'))
  await p.goto(offline)
  await click(p, 'Pick up')
  await click(p, 'Swap TRI-01')
  await dialog(p).getByText('TRI-02', { exact: true }).waitFor()
  await click(p, 'Close')
  await click(p, 'New booking')
  await fill(p, 'Booking title', 'DST')
  await p.getByRole('checkbox', { name: /REC-01/ }).check()
  for (const ambiguous of ['2026-03-08T02:30', '2026-11-01T01:30']) {
    await fill(p, 'Pickup', ambiguous)
    await fill(p, 'Due', ambiguous.slice(0, 10) + 'T04:00')
    await click(p, 'Reserve all')
    await dialog(p)
      .getByText(/unambiguous local time/)
      .waitFor()
  }
})
test('stale exports are blocked and a malformed upload cannot replace a live ledger', async (t) => {
  const url = await server(t)
  const { p, ctx } = await setup(t)
  await p.goto(url)
  await click(p, 'Records')
  const writer = await ctx.newPage()
  await writer.goto(url)
  await click(writer, 'Load example')
  await click(writer, 'Add example data')
  await button(writer, 'Swap MIC-01').waitFor()
  await click(p, 'Download backup')
  await dialog(p)
    .getByText(/changed in another tab/)
    .first()
    .waitFor()
  await click(dialog(p), 'Reload ledger')
  const saved = await file(p, 'Download backup')
  await p.locator('input[type=file]').setInputFiles({
    name: 'copy.json',
    mimeType: 'application/json',
    buffer: Buffer.from(saved.toString().replace('MIC-02', 'MIC-99')),
  })
  await dialog(p)
    .getByText(/Invalid data/)
    .waitFor()
  await click(p, 'Close')
  assert.ok((await file(p, 'Download backup')).equals(saved))
})

test('availability announces the same custody state as the visual badge', async (t) => {
  const { p } = await setup(t, { offline: true })
  await p.goto(offline)
  async function matchLabels(expectedBattery) {
    const rows = await p.locator('button.track').evaluateAll((nodes) =>
      nodes.map((el) => ({
        code: el.querySelector('code').textContent,
        badge: el.querySelector('.badge').textContent,
        name: el.getAttribute('aria-label'),
      })),
    )
    assert.equal(rows.find((r) => r.code === 'BAT-01')?.badge, expectedBattery)
    for (const row of rows) {
      assert.ok(row.name.startsWith(row.code + ' ' + row.badge), JSON.stringify(row))
    }
  }
  await matchLabels('Checked out')
  await click(p, 'Open Night market')
  await click(p, 'Jump to pickup')
  await click(p, 'Close')
  await matchLabels('Overdue')
  await click(p, 'Return pieces')
  await scan(p, 'BAT-01')
  await click(p, 'Record return')
  await click(p, 'Close')
  await matchLabels('Ready')
  await p.reload()
  await click(p, '中文')
  await matchLabels('已借出')
})

const maxCode = 'A'.repeat(31) + '7'
async function register(p, code) {
  await click(p, 'Add piece')
  await fill(p, 'Name', 'Practice lamp')
  await fill(p, 'Replacement group', 'Lamp')
  const entry = p.getByLabel('Asset code', { exact: true })
  await entry.pressSequentially(code)
  await click(p, 'Save piece')
}
test('asset registration rejects overlong codes and Unicode aliases without changing inventory', async (t) => {
  const { p } = await setup(t, { offline: true })
  await p.goto(offline)
  await click(p, 'Equipment')
  for (const raw of [maxCode + '8', 'ß', ' SS', 'A ', 'ＳＳ']) {
    await register(p, raw)
    assert.equal(await dialog(p).count(), 1, raw)
    assert.match(await dialog(p).getByRole('alert').innerText(), /1–32/)
    await click(p, 'Close')
  }
  await register(p, 'ss')
  assert.equal(await button(p, 'Open SS').count(), 1)
  assert.equal(await button(p, 'Open ' + maxCode).count(), 0)
})

for (const [name, valid, invalid] of [
  ['a valid prefix of a longer scan', maxCode, maxCode + '8'],
  ['a Unicode case mapping', 'SS', 'ß'],
  ['a padded code', 'LAMP-1', 'LAMP-1 '],
]) {
  test('neither pickup nor return accepts ' + name, async (t) => {
    const { p } = await setup(t, { offline: true })
    await p.goto(offline)
    await click(p, 'Equipment')
    await register(p, valid)
    await click(p, 'Bookings')
    await click(p, 'New booking')
    await fill(p, 'Booking title', 'Scanner practice')
    await dialog(p)
      .getByRole('checkbox', { name: new RegExp(valid + '\\s*Practice lamp') })
      .check()
    await click(p, 'Reserve all')
    const input = dialog(p).getByRole('textbox', { name: 'Scan asset code' })
    for (const stage of ['Check', 'Find']) {
      for (const method of ['wedge', 'button']) {
        await input.focus()
        if (method === 'wedge') {
          await input.pressSequentially(invalid)
          await input.press('Enter')
        } else {
          await input.fill(invalid)
          await click(p, stage)
        }
        if (stage === 'Check') assert.ok(await button(p, 'Check out all').isDisabled(), method)
        else assert.equal(await button(p, 'Record return').count(), 0, method)
        assert.match(await dialog(p).getByRole('alert').innerText(), /1–32/)
        assert.equal(await input.inputValue(), '')
      }
      await scan(p, valid.toLowerCase())
      if (stage === 'Check') await click(p, 'Check out all')
      else await click(p, 'Record return')
    }
    await dialog(p).getByText('Closed', { exact: true }).waitFor()
    await click(p, 'Close')
    await click(p, 'Records')
    const saved = JSON.parse(await file(p, 'Download backup'))
    const changes = saved.events.map((e) => e.command).filter((c) => c.id === 5)
    assert.deepEqual(changes, [
      { type: 'out', id: 5, codes: [valid] },
      { type: 'back', id: 5, code: valid, status: 'ready' },
    ])
  })
}

test('multiline insertions never collapse to a valid one-line asset code', async (t) => {
  const { p } = await setup(t, { offline: true })
  await p.goto(offline)
  await click(p, 'Return pieces')
  const input = dialog(p).getByRole('textbox', { name: 'Scan asset code' })
  await input.focus()
  await p.keyboard.insertText('BAT-01\n')
  await input.press('Enter')
  assert.equal(await button(p, 'Record return').count(), 0)
})

test('the private link reconnects the same locked tab and scrubs every fragment', async (t) => {
  const url = await server(t)
  const { p, traffic } = await setup(t)
  await p.goto(url)
  await click(p, 'Load example')
  await click(p, 'Add example data')
  await button(p, 'Swap MIC-01').waitFor()
  await p.reload()
  await p.getByText(/Open the current private link/).waitFor()
  await p.goto(url)
  await p.waitForFunction(() => location.hash === '')
  await button(p, 'Swap MIC-01').waitFor()
  await click(p, 'Records')
  assert.equal(
    JSON.parse(await file(p, 'Download backup')).events.filter((e) => e.command.type === 'book')
      .length,
    4,
  )
  assert.ok(traffic.every((u) => !u.includes('#') && !u.includes('?')))
})
test('an open tab scrubs repeated or invalid fragments without breaking its session or draft', async (t) => {
  const url = await server(t)
  const { p } = await setup(t)
  await p.goto(url)
  await click(p, 'Add piece')
  await fill(p, 'Asset code', 'LAB-04')
  await fill(p, 'Name', 'Test light')
  await fill(p, 'Replacement group', 'Light')
  for (const location of [
    url,
    new URL('#bad-fragment', url).href,
    new URL('#' + '0'.repeat(64), url).href,
  ]) {
    await p.goto(location)
    await p.waitForFunction(() => !window.location.hash)
    assert.equal(await p.getByLabel('Asset code', { exact: true }).inputValue(), 'LAB-04')
  }
  await click(p, 'Save piece')
  await click(p, 'Equipment')
  await button(p, 'Open LAB-04').waitFor()
})

async function practiceClock(t) {
  const { p } = await setup(t, { offline: true, timezoneId: 'UTC' })
  await p.clock.install({ time: new Date('2027-04-17T12:00:00Z') })
  await p.goto(offline)
  await click(p, 'Swap MIC-01')
  await click(p, 'Confirm swap')
  await click(p, 'Review CBL-01')
  await dialog(p).getByRole('combobox', { name: 'Condition' }).selectOption('ready')
  await click(p, 'Save condition')
  assert.match(await p.locator('main').innerText(), /No pickups at risk/)
  return p
}
test('counter updates with focus on a queue button after Escape, even when its label changes', async (t) => {
  const p = await practiceClock(t)
  await click(p, 'Open Night market')
  await p.keyboard.press('Escape')
  assert.equal(await p.evaluate(() => document.activeElement?.dataset.act), 'loan:2')
  await p.clock.fastForward(46 * 60000)
  const panel = p.locator('main')
  assert.doesNotMatch(await panel.innerText(), /No pickups at risk/)
  assert.match(await panel.innerText(), /BAT-01 · Overdue #1/)
  assert.equal(await p.evaluate(() => document.activeElement?.dataset.act), 'loan:2')
  assert.ok(await p.locator('.queue button:focus').count())
  await p.keyboard.press('Enter')
  assert.match(await dialog(p).innerText(), /BAT-01 · Overdue #001/)
  assert.equal(await button(p, 'Check out all').count(), 0)
})
test('date preview refreshes while preserving the active booking draft and the opener', async (t) => {
  const p = await practiceClock(t)
  await click(p, 'New booking')
  await fill(p, 'Booking title', 'Before the next shoot')
  await fill(p, 'Pickup', '2027-04-17T12:30')
  await fill(p, 'Due', '2027-04-17T12:40')
  const tick = dialog(p).getByRole('checkbox', { name: /^BAT-01/ })
  await tick.check()
  await p.getByLabel('Booking title').focus()
  await p.getByLabel('Booking title').evaluate((el) => el.setSelectionRange(1, 1))
  assert.match(await dialog(p).innerText(), /1 pieces? available/)
  await p.clock.fastForward(26 * 60000)
  assert.match(await dialog(p).innerText(), /BAT-01 · Overdue #001/)
  assert.equal(await p.getByLabel('Booking title').inputValue(), 'Before the next shoot')
  assert.deepEqual(
    await p.evaluate(() => [document.activeElement.name, document.activeElement.selectionStart]),
    ['title', 1],
  )
  assert.ok(await tick.isChecked())
  assert.equal(await p.getByLabel('Due', { exact: true }).inputValue(), '2027-04-17T12:40')
  await p.keyboard.press('Escape')
  assert.match(await p.locator('main').innerText(), /BAT-01 · Overdue #1/)
  assert.equal(await p.evaluate(() => document.activeElement?.dataset.act), 'book')
})
test('live changes preserve return scans, list filters, and keyboard focus', async (t) => {
  const p = await practiceClock(t)
  await click(p, 'Return pieces')
  const entry = p.getByLabel('Scan asset code')
  await entry.fill('BAT-0')
  await p.clock.fastForward(26 * 60000)
  assert.match(await dialog(p).innerText(), /Overdue/)
  assert.equal(await entry.inputValue(), 'BAT-0')
  assert.ok(await entry.evaluate((el) => el === document.activeElement))
  await entry.press('1')
  await entry.press('Enter')
  await button(p, 'Record return').waitFor()
  await p.keyboard.press('Escape')
  await click(p, 'Bookings')
  const filter = p.getByRole('searchbox')
  await filter.fill('Portrait walk')
  assert.doesNotMatch(await p.locator('main').innerText(), /Night market/)
  await p.clock.fastForward(80 * 60000)
  assert.match(await p.locator('main').innerText(), /Missed pickup/)
  assert.equal(await filter.inputValue(), 'Portrait walk')
  assert.ok(await filter.evaluate((el) => el === document.activeElement))
  assert.doesNotMatch(await p.locator('main').innerText(), /Night market/)
})
test('open booking updates its availability at the return deadline', async (t) => {
  const p = await practiceClock(t)
  await click(p, 'Open Night market')
  await button(p, 'Print slip').focus()
  await p.clock.fastForward(46 * 60000)
  assert.match(await dialog(p).innerText(), /BAT-01 · Overdue #001/)
  assert.ok(await button(p, 'Print slip').evaluate((el) => el === document.activeElement))
  assert.doesNotMatch(await dialog(p).innerText(), /Pickup opens/)
})

test('a focused jump button survives a warning changing around it', async (t) => {
  const p = await practiceClock(t)
  await click(p, 'Open Night market')
  const jump = button(p, 'Jump to pickup')
  await jump.focus()
  await p.clock.fastForward(26 * 60000)
  assert.ok(await jump.evaluate((el) => el === document.activeElement))
  assert.match(await dialog(p).innerText(), /Overdue/)
})
test('pickup opens on the clock and an expired checklist cannot issue a loan', async (t) => {
  const p = await practiceClock(t)
  await click(p, 'Open Still life workshop')
  await p.clock.fastForward(161 * 60000)
  await click(p, 'Start pickup')
  for (const checkbox of await dialog(p).getByRole('checkbox').all()) await checkbox.check()
  const issue = button(p, 'Check out all')
  assert.ok(await issue.isEnabled())
  await issue.focus()
  await p.clock.fastForward(2 * 60000)
  assert.ok(await issue.evaluate((el) => el === document.activeElement))
  await p.clock.fastForward(125 * 60000)
  assert.match(await dialog(p).innerText(), /Missed pickup/)
  assert.ok(await issue.isDisabled())
})
test('piece inspection follows the same deadline as the timeline without taking focus', async (t) => {
  const p = await practiceClock(t)
  await click(p, 'Equipment')
  await click(p, 'Open BAT-01')
  const edit = button(p, 'Edit piece')
  await edit.focus()
  await p.clock.fastForward(26 * 60000)
  assert.match(await dialog(p).innerText(), /Overdue/)
  assert.ok(await edit.evaluate((el) => el === document.activeElement))
})
test('a proposed replacement that becomes overdue is never silently switched to another code', async (t) => {
  const p = await practiceClock(t)
  await click(p, 'Pick up')
  for (const checkbox of await dialog(p).getByRole('checkbox').all()) await checkbox.check()
  await click(p, 'Check out all')
  await click(p, 'Close')
  await click(p, 'Open Still life workshop')
  await click(p, 'Swap TRI-02')
  const choice = dialog(p).getByRole('radio', { name: /TRI-01/ })
  assert.ok(await choice.isChecked())
  await p.clock.fastForward(101 * 60000)
  assert.ok(await choice.isDisabled())
  assert.ok(await button(p, 'Confirm swap').isDisabled())
  assert.match(await dialog(p).innerText(), /Overdue #003/)
})

async function printSlip(p, label) {
  const printButton = await button(p, label).elementHandle()
  await p.emulateMedia({ media: 'print' })
  await p.evaluate(() => {
    delete window.printed
    window.addEventListener(
      'beforeprint',
      () => {
        window.printed = {
          text: document.body.innerText,
          visible: document.getElementById('slip').getBoundingClientRect().height > 0,
        }
      },
      { once: true },
    )
  })
  await printButton.evaluate((el) => el.click())
  await p.waitForFunction(() => window.printed)
  const printed = await p.evaluate(() => window.printed)
  await p.emulateMedia({ media: 'screen' })
  return printed
}
for (const language of ['English', '中文'])
  test(
    'identical calendar dates across years on screen and in printed slips in ' + language,
    async (t) => {
      const { p } = await setup(t, {
        offline: true,
        timezoneId: 'UTC',
        viewport: { width: 360, height: 840 },
      })
      await p.clock.setFixedTime(new Date('2027-04-17T12:00:00Z'))
      await p.goto(offline)
      await click(p, 'Bookings')
      await click(p, 'New booking')
      await fill(p, 'Booking title', 'Annual field study')
      await fill(p, 'Pickup', '2027-04-18T12:00')
      await fill(p, 'Due', '2028-04-18T12:00')
      await p.getByRole('checkbox', { name: /REC-01/ }).check()
      await click(p, 'Reserve all')
      await layout(p)
      const dates = /2027.*2028/
      assert.match(await dialog(p).innerText(), dates)
      await click(p, 'Close')
      if (language === '中文') await click(p, '中文')
      assert.match(await p.locator('main').innerText(), dates)
      await click(p, language === '中文' ? '打开 Annual field study' : 'Open Annual field study')
      await layout(p)
      assert.match(await dialog(p).innerText(), dates)
      assert.match(
        (await printSlip(p, language === '中文' ? '打印交接单' : 'Print slip')).text,
        dates,
      )
    },
  )
test('an oversized restore gives a file-specific diagnostic and preserves the existing ledger', async (t) => {
  const { p } = await setup(t, { offline: true })
  await p.goto(offline)
  await click(p, 'Records')
  const original = await file(p, 'Download backup')
  for (const [message, language] of [
    [/backup file.*4 MiB/i, '中文'],
    [/备份文件.*4 MiB/, 'English'],
  ]) {
    await p.locator('input[type=file]').setInputFiles({
      name: 'oversize.json',
      mimeType: 'application/json',
      buffer: Buffer.alloc(4 * 1024 * 1024 + 1),
    })
    await dialog(p).getByRole('alert').waitFor()
    assert.match(await dialog(p).innerText(), message)
    await p.keyboard.press('Escape')
    await click(p, language)
  }
  assert.ok((await file(p, 'Download backup')).equals(original))
})
