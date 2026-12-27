import { check, maxBytes, type Command, type Condition } from '../domain/desk.ts'
import { backup, readBackup, report } from '../domain/files.ts'
import { app, button, fault, message, modal, say, sheet, submit, updateRegion } from './common.ts'
import {
  availabilityDialog,
  booking,
  details,
  guide,
  kitForm,
  move,
  pieceForm,
  preview,
  readCode,
  selection,
  span,
  value,
} from './forms.ts'
import {
  backDialog,
  conditionDialog,
  detailFields,
  getLoan,
  inspect,
  loanDialog,
  printSlip,
  scan,
  staged,
  swapDialog,
  updateLoanTime,
} from './loan.ts'
import { filterRows, render, updatePageTime } from './pages.ts'
import { api, connect, consumeLink, demo, load, now, restore, seed, t, ui, write } from './state.ts'

let pending = '',
  selected = 0
function download(text: string, suffix: string) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(
    new Blob([text], {
      type: suffix.endsWith('csv') ? 'text/csv;charset=utf-8' : 'application/json',
    }),
  )
  link.href = url
  link.download = 'geartern-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + suffix
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 15000)
}
function close() {
  sheet.close()
  if (dirtyPage) {
    updatePageTime(now())
    dirtyPage = false
  }
  sheet.innerHTML = ''
  pending = ''
  staged.clear()
}
function refresh(loan?: number) {
  dirtyPage = false
  close()
  render()
  if (loan) {
    selected = loan
    loanDialog(loan)
  }
}
async function save(command: Command, reopen?: number) {
  await write(command)
  refresh(reopen)
  say(t('Change recorded', '已保存变更'))
}
function confirm(title: string, description: string, action: string, label: string) {
  modal(title, `<p>${description}</p>${button(action, label, 'solid')}`)
}
async function act(key: string) {
  const [action, arg, code] = key.split(':')
  const id = Number(arg)
  const p = ui.desk.pieces.get(arg)
  if (!demo && ['print', 'csv', 'backup', 'recovery'].includes(action)) {
    const latest = await api('revision')
    ui.stale = latest.revision !== ui.revision
    check(!ui.stale, 'stale')
  }
  switch (action) {
    case 'close':
      close()
      break
    case 'page':
      ui.page = arg
      refresh()
      window.scrollTo(0, 0)
      break
    case 'language':
      ui.zh = !ui.zh
      render()
      break
    case 'guide':
      guide()
      break
    case 'reload':
      await load()
      refresh()
      break
    case 'reset':
      confirm(
        t('Reset demo', '重置演示'),
        t(
          'Discard changes in this tab and start again with the photography club.',
          '放弃此标签页的变更，重新载入摄影社示例。',
        ),
        'seed',
        t('Reset this tab', '重置当前标签页'),
      )
      break
    case 'example':
      confirm(
        t('Photography club', '摄影社'),
        t(
          'This adds permanent synthetic records to the empty ledger. Download a blank backup first if you want to restore it later.',
          '示例将永久写入空白记录。若要恢复空白状态，请先下载空白备份。',
        ),
        'seed',
        t('Add example data', '添加示例数据'),
      )
      break
    case 'seed':
      await seed()
      ui.page = 'counter'
      refresh()
      break
    case 'jump':
      check(demo)
      ui.offset = Math.max(ui.offset, getLoan(id).start - Date.now())
      refresh(id)
      break
    case 'loan':
      selected = id
      staged.clear()
      loanDialog(id)
      break
    case 'piece':
      pieceForm(p)
      break
    case 'kit':
      kitForm(ui.desk.kits[id - 1])
      break
    case 'inspect':
      inspect(p!)
      break
    case 'condition':
      conditionDialog(p!)
      break
    case 'book':
      booking(id)
      break
    case 'move':
      move(getLoan(id))
      break
    case 'availability':
      availabilityDialog()
      break
    case 'details':
      modal(
        t('Edit details', '编辑资料'),
        `<form data-form="details:${id}">${detailFields(getLoan(id))}${submit(t('Save details', '保存资料'))}</form>`,
      )
      break
    case 'cancel':
      confirm(
        t('Cancel booking', '取消预约'),
        t(
          'Release the entire reservation and retain its history?',
          '释放此预约全部设备并保留历史？',
        ),
        'cancelled:' + id,
        t('Release reservation', '释放预约'),
      )
      break
    case 'cancelled':
      await save({ type: 'cancel', id })
      break
    case 'swap':
      swapDialog(getLoan(id), code)
      break
    case 'out':
      await save({ type: 'out', id, codes: [...staged] }, id)
      break
    case 'back':
      backDialog(getLoan(id), code)
      break
    case 'print':
      printSlip(getLoan(id))
      break
    case 'backup':
      download(await backup(ui.desk), 'backup.json')
      break
    case 'csv':
      download(report(ui.desk, now()), 'movements.csv')
      break
    case 'recovery':
      download((await api('recovery')).data, 'previous.json')
      break
    case 'restore':
      await restore(pending)
      refresh()
      say(t('Ledger restored', '记录已恢复'))
      break
  }
}
async function send(form: HTMLFormElement) {
  const [action, arg, code] = form.dataset.form!.split(':')
  const id = Number(arg)
  const data = new FormData(form)
  const status = value(data, 'status') as Condition
  const name = value(data, 'name')
  switch (action) {
    case 'piece':
      await save({
        type: arg ? 'edit' : 'piece',
        code: arg || readCode(data),
        name,
        group: value(data, 'group'),
      })
      break
    case 'condition':
      if (ui.desk.pieces.get(arg)?.status === status) close()
      else await save({ type: 'condition', code: arg, status })
      break
    case 'scan': {
      form.reset()
      scan(getLoan(selected), readCode(data))
      break
    }
    case 'swap':
      await save({ type: 'swap', id, from: code, to: value(data, 'to') })
      break
    case 'back':
      check(status !== 'retired')
      await save({ type: 'back', id, code, status }, id)
      break
    case 'book':
      await save(
        { type: 'book', ...details(data), ...span(data), ...selection(data) },
        ui.desk.loans.length + 1,
      )
      break
    case 'kit':
      await save({ type: 'kit', id, name, codes: selection(data).codes })
      break
    case 'move':
      await save({ type: 'move', id, ...span(data) }, id)
      break
    case 'details':
      await save({ type: 'details', id, ...details(data) }, id)
      break
  }
}
async function review(file: File) {
  check(file.size <= maxBytes, 'oversizedBackup')
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      await file.arrayBuffer(),
    )
    const d = await readBackup(text, demo ? Infinity : now())
    pending = text
    confirm(
      t('Replace current ledger?', '替换当前记录？'),
      t(
        `Incoming backup contains ${d.pieces.size} pieces, ${d.loans.length} bookings and ${d.events.length} changes. It will replace all ${ui.desk.events.length} current changes. `,
        `备份包含 ${d.pieces.size} 件设备、${d.loans.length} 条预约和 ${d.events.length} 次变更，将替换现有的 ${ui.desk.events.length} 次变更。`,
      ) +
        (demo
          ? t('The current tab cannot undo this.', '此标签页无法撤销。')
          : t(
              'The server retains only the most recent pre-restore copy.',
              '服务器只保留最近一次恢复前的副本。',
            )),
      'restore',
      t('Replace ledger', '替换记录'),
    )
  } catch {
    throw Error('invalid')
  }
}
async function perform(fn: () => Promise<void>) {
  if (ui.busy) return
  ui.busy = true
  try {
    await fn()
  } catch (e) {
    fault(e)
  } finally {
    ui.busy = false
  }
}
document.addEventListener('click', (event) => {
  const target = (event.target as Element).closest<HTMLButtonElement>('button[data-act]')
  if (target) void perform(() => act(target.dataset.act!))
})
sheet.addEventListener('cancel', (event) => {
  event.preventDefault()
  if (!ui.busy) close()
})
// Single-line inputs can strip line breaks before FormData sees a pasted or dropped value.
function guardCode(event: Event, text?: string | null) {
  const input = event.target
  if (input instanceof HTMLInputElement && input.name === 'code' && text && /[\r\n]/.test(text)) {
    event.preventDefault()
    input.value = ''
    fault(Error('code'))
  }
}
sheet.addEventListener('beforeinput', (event) => guardCode(event, event.data))
sheet.addEventListener('paste', (event) =>
  guardCode(event, event.clipboardData?.getData('text/plain')),
)
sheet.addEventListener('drop', (event) =>
  guardCode(event, event.dataTransfer?.getData('text/plain')),
)
sheet.addEventListener('submit', (event) => {
  event.preventDefault()
  void perform(() => send(event.target as HTMLFormElement))
})
document.addEventListener('input', (event) => {
  const target = event.target as HTMLInputElement
  if (target.type === 'search') {
    filterRows(target.value)
  } else if (target.form && ['codes', 'kits', 'start', 'end'].includes(target.name))
    preview(target.form)
})
document.addEventListener('change', (event) => {
  const target = event.target as HTMLInputElement
  if (target.type === 'file' && target.files?.length) {
    const file = target.files[0]
    target.value = ''
    void perform(() => review(file))
  }
  if (target.name === 'to') updateLoanTime(now())
  if (target.name === 'stage') {
    if (target.checked) staged.add(target.value)
    else staged.delete(target.value)
    const count = getLoan(selected).items.length
    sheet.querySelector<HTMLButtonElement>('[data-act^="out:"]')!.disabled = count !== staged.size
    sheet.querySelector('#tally')!.textContent = staged.size + ' / ' + count
  }
})
let dirtyPage = false
let running = false
async function boot(link = '') {
  try {
    if (demo) await load()
    else if (!(await connect(link))) return
    refresh()
  } catch (e) {
    if (running) return
    app.textContent = 'GearTern · ' + message(e)
    ui.zh = true
    app.append(document.createElement('br'), message(e))
    ui.zh = false
    return
  }
  if (running) return
  running = true
  let lastTime = now()
  function updateClock() {
    if (document.hidden || ui.busy) return
    const at = now()
    const from = Math.min(lastTime, at),
      to = Math.max(lastTime, at)
    const crossed = (instant: number) => from < instant && instant <= to
    if (
      Math.floor(lastTime / 60000) === Math.floor(at / 60000) &&
      !ui.desk.loans.some((l) => crossed(l.start) || crossed(l.end))
    )
      return
    lastTime = at
    if (sheet.open) {
      // The native dialog restores focus to its opener on close. Leave the inert page
      // in place until then and update the visible availability or loan independently.
      dirtyPage = true
      const form = sheet.querySelector('form')
      if (form) preview(form)
      updateLoanTime(at)
    } else updatePageTime(at)
  }
  document.addEventListener('visibilitychange', updateClock)
  setInterval(async () => {
    if (document.hidden || ui.busy) return
    const revision = ui.revision
    updateClock()
    if (demo) return
    const sync = document.querySelector<HTMLElement>('#sync')!
    try {
      const current = await api('revision')
      if (ui.busy || revision !== ui.revision) return
      ui.stale = current.revision !== revision
      const next = ui.stale
        ? message(Error('stale')) + button('reload', t('Reload ledger', '重新载入'))
        : ''
      updateRegion(sync, next)
    } catch {
      sync.textContent = t(
        'Disconnected. Reopen the server link to verify changes.',
        '连接中断，请重新打开服务器链接核对变更。',
      )
    }
  }, 4000)
}
if (demo) void boot()
else {
  let opening = Promise.resolve()
  function openLink() {
    const link = consumeLink()
    opening = opening.then(() => boot(link))
  }
  window.addEventListener('hashchange', openLink)
  openLink()
}
