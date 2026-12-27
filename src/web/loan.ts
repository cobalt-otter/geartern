import {
  availability,
  candidates,
  check,
  claims,
  phase,
  type Loan,
  type Piece,
} from '../domain/desk.ts'
import {
  badge,
  button,
  codeField,
  conditionSelect,
  esc,
  field,
  issueList,
  modal,
  num,
  pieceIcon,
  sheet,
  status,
  submit,
  updateRegion,
} from './common.ts'
import { demo, differentYears, now, range, stamp, t, ui } from './state.ts'

export const staged = new Set<string>()
export function getLoan(id: number) {
  const loan = ui.desk.loans[id - 1]
  check(loan)
  return loan
}
function history(l: Loan) {
  let serial = 0
  const entries = ui.desk.events
    .map(({ at, command: c }) => {
      let line = ''
      if (c.type === 'book') {
        if (++serial === l.id)
          line =
            t('Reserved', '预约') +
            ' · ' +
            range(c.start, c.end) +
            ' · ' +
            l.items.map((i) => i.original).join(', ')
      } else if ('id' in c && c.id === l.id) {
        switch (c.type) {
          case 'swap':
            line = c.from + ' → ' + c.to
            break
          case 'move':
            line = t('Rescheduled', '改期') + ' · ' + range(c.start, c.end)
            break
          case 'details':
            line = t('Booking details edited', '预约信息已修改')
            break
          case 'cancel':
            line = status('cancelled')
            break
          case 'out':
            line = status('out') + ' · ' + c.codes.join(', ')
            break
          case 'back':
            line =
              c.code + ' · ' + (c.status === 'ready' ? t('Returned', '已归还') : status(c.status))
            break
        }
      }
      return line ? `<li><small>${stamp(at)}</small>${esc(line)}</li>` : ''
    })
    .join('')
  return `<details><summary>${t('Booking history', '预约历史')}</summary><ol>${entries}</ol></details>`
}
export function impact(code: string, exclude?: number) {
  const list = claims(ui.desk, code).filter((l) => l.id !== exclude && !l.out && l.end > now())
  if (!list.length) return ''
  return `<section class="impact"><b>${t('Reservations using this piece', '使用此设备的预约')}</b>${list.map((l) => `<small>${num(l)} · ${esc(l.title)} · ${range(l.start, l.end)}</small>`).join('')}</section>`
}
function scanner(out: boolean) {
  return `<form data-form="scan" class="scan">${codeField(true)}${submit(out ? t('Find', '查找') : t('Check', '核对'))}</form>`
}
function handoff(l: Loan, at: number) {
  const state = phase(l, at),
    id = l.id
  const issues =
    state === 'held'
      ? availability(
          ui.desk,
          l.items.map((i) => i.code),
          l.start,
          l.end,
          at,
          id,
        )
      : []
  const pickup = state === 'held' && at >= l.start && issues.length === 0
  const later = state === 'held' && at < l.start
  const countdown = later
    ? `<div class="impact">${t('Pickup opens', '可取件时间')} · ${stamp(l.start, differentYears(l.start, l.end))} ${demo ? button('jump:' + id, t('Jump to pickup', '跳到取件时间'), 'plain', 'clock') : ''}</div>`
    : ''
  const blocked = issues.length
    ? `<p>${t('Resolve these conflicts before pickup.', '取件前请处理以下冲突。')}</p>${issueList(issues)}`
    : ''
  return { state, pickup, notice: countdown + blocked }
}

// Keep the scanner, checklist and expanded history mounted while a loan is on screen.
export function updateLoanTime(at: number) {
  const inspection = sheet.querySelector<HTMLElement>('[data-custody]')
  if (inspection)
    updateRegion(
      inspection,
      badge(getLoan(Number(inspection.dataset.custody)).end <= at ? 'late' : 'out'),
    )
  const swapForm = sheet.querySelector<HTMLFormElement>('form[data-form^="swap:"]')
  if (swapForm) updateSwap(swapForm, at)
  const line = sheet.querySelector<HTMLElement>('[data-loan]')
  if (!line) return
  const l = getLoan(Number(line.dataset.loan))
  const { state, pickup, notice } = handoff(l, at)
  const pill = line.querySelector('.badge')!
  if (!pill.classList.contains(state)) pill.outerHTML = badge(state)
  const panel = sheet.querySelector<HTMLElement>('#pickup-window')!
  const scanner = sheet.querySelector<HTMLFormElement>('.scan')
  const contents =
    pickup && !scanner ? button('loan:' + l.id, t('Start pickup', '开始取件'), 'solid') : notice
  updateRegion(panel, contents)
  if (!l.out) {
    // Preserve typed values across expiry, but prevent acting on an expired checklist.
    const issue = sheet.querySelector<HTMLButtonElement>('[data-act^="out:"]')
    if (issue) issue.disabled = !pickup || staged.size !== l.items.length
    for (const control of sheet.querySelectorAll<HTMLInputElement | HTMLButtonElement>(
      '.scan input, .scan button, [name=stage]',
    ))
      control.disabled = !pickup
    for (const swap of sheet.querySelectorAll<HTMLButtonElement>('[data-act^="swap:"]'))
      swap.disabled = state !== 'held'
  }
}
export function loanDialog(id: number) {
  const l = getLoan(id)
  const { state, pickup, notice } = handoff(l, now())
  const active = !!l.out && state !== 'closed'
  const waiting = state === 'held' || state === 'missed'
  const pieces = l.items
    .map((i) => {
      const code = i.code
      const swap = button(
        'swap:' + id + ':' + code,
        pickup ? '' : t('Swap', '替换'),
        pickup ? 'ghost' : '',
        'swap',
        t('Swap ', '替换 ') + code,
      )
      const prompt = i.back
        ? badge(i.back.status)
        : active
          ? button(
              'back:' + id + ':' + code,
              t('Return', '归还'),
              '',
              '',
              t('Return ', '归还 ') + code,
            )
          : pickup
            ? swap +
              `<label class="tick"><input type="checkbox" name="stage" aria-label="${t('Checked ', '已核对 ') + code}" value="${code}" ${staged.has(code) ? 'checked' : ''}>${t('Checked', '已核对')}</label>`
            : state === 'held'
              ? swap
              : ''
      return `<div class="row"><span class="tile">${pieceIcon(code)}</span><div class="grow"><b>${esc(i.name)}</b><small><code>${i.original === code ? code : i.original + ' → ' + code}</code>${i.back ? ' · ' + stamp(i.back.at) : ''}</small></div>${prompt}</div>`
    })
    .join('')
  const actions = waiting
    ? button('details:' + id, t('Edit details', '编辑资料')) +
      button('move:' + id, t('Reschedule', '改期')) +
      button('cancel:' + id, t('Cancel booking', '取消预约'), 'danger')
    : ''
  const custody = active
    ? l.items
        .filter((i) => !i.back)
        .map((i) => impact(i.code, id))
        .join('')
    : ''
  modal(
    num(l) + ' · ' + l.title,
    `
 <div class="line" data-loan="${id}">${badge(state)} <span>${esc(l.kits.map((k) => k.name).join(' + '))}</span></div>
 ${l.alias || l.note ? `<details><summary>${t('Private details', '私密资料')}</summary><p>${esc(l.alias)}</p><p>${esc(l.note)}</p></details>` : ''}
 <div id="pickup-window" aria-live="polite">${notice}</div>
 ${pickup || active ? scanner(active) : ''}
 <div class="loan-items">${pieces}</div>
 ${pickup ? `<div class="actions"><button class="solid" type="button" data-act="out:${id}" ${staged.size !== l.items.length ? 'disabled' : ''}>${t('Check out all', '全部借出')}</button><small id="tally">${staged.size} / ${l.items.length}</small></div>` : ''}
 ${custody}${history(l)}<div class="actions">${button('print:' + id, t('Print slip', '打印交接单'), '', 'print')}${actions}</div>
 `,
    range(l.start, l.end),
  )
}
export function scan(l: Loan, code: string) {
  check(l.items.some((i) => i.code === code && !i.back) && !staged.has(code), 'scan')
  if (l.out) backDialog(l, code)
  else {
    staged.add(code)
    loanDialog(l.id)
  }
}
export function backDialog(l: Loan, code: string) {
  const p = ui.desk.pieces.get(code)!
  modal(
    t('Resolve piece', '处理归还') + ' · ' + code,
    `
 <p>${t('Choose Ready only after inspection. In repair, Missing and Lost close this line and block other pickups.', '查验后才可选择可用。维修中、待找回、确认丢失将结清此件并阻止其他预约取用。')}</p>
 ${impact(code, l.id)}
 <form data-form="back:${l.id}:${code}">${conditionSelect(p, true)}<div class="actions">${submit(t('Record return', '确认归还'))}${button('loan:' + l.id, t('Go back', '返回'))}</div></form>`,
    p.name,
  )
}
// Never silently select a different spare when a previously eligible one goes late.
function updateSwap(form: HTMLFormElement, at: number) {
  const loan = getLoan(Number(form.dataset.form!.split(':')[1]))
  const expired = phase(loan, at) !== 'held'
  const issues = []
  for (const option of form.querySelectorAll<HTMLInputElement>('[name=to]')) {
    const conflicts = availability(ui.desk, [option.value], loan.start, loan.end, at, loan.id)
    option.disabled = expired || conflicts.length > 0
    issues.push(...conflicts)
  }
  form.querySelector('button')!.disabled = !form.querySelector('input:checked:enabled')
  updateRegion(form.querySelector('.swap-notice')!, expired ? badge('missed') : issueList(issues))
}
export function swapDialog(l: Loan, code: string) {
  const spare = candidates(ui.desk, l, code, now())
  const item = l.items.find((i) => i.code === code)!
  modal(
    t('Swap ', '替换 ') + code,
    `
 <p>${t('Only this booking changes. Confirm the replacement fits the job. Each option matches the original group and is free for the entire reservation.', '仅变更本次预约。请确认替代设备适用。选项与原设备同组，且在整个预约时段可用。')}</p>
 <div class="impact">${num(l)} · ${esc(l.title)}<small>${range(l.start, l.end)}</small></div>
 ${spare.length ? `<form data-form="swap:${l.id}:${code}">${spare.map((p, i) => `<label class="option"><input type="radio" name="to" value="${p.code}" ${i === 0 ? 'checked' : ''}><b>${p.code}</b> ${esc(p.name)}</label>`).join('')}<div class="swap-notice" aria-live="polite"></div>${submit(t('Confirm swap', '确认替换'))}</form>` : `<p>${t('No matching spare. Check repairs, register another piece in this group, or revisit the dates.', '无同组备件。请检查维修进度、登记同组设备或调整时间。')}</p>${button('inspect:' + code, t('View piece', '查看设备'))}`}`,
    item.name + ' · ' + item.group,
  )
}
export function conditionDialog(p: Piece) {
  modal(
    t('Change condition', '调整状态') + ' · ' + p.code,
    `<p>${t('Set Ready only after recovery or repair and inspection. Any other state blocks this piece until manually cleared.', '仅在找回、修复并检查后才可标记为可用。其他状态会持续阻止借出，直到人工解除。')}</p>
 ${impact(p.code)}<form data-form="condition:${p.code}">${conditionSelect(p)}${submit(t('Save condition', '保存状态'))}</form>`,
    p.name,
  )
}
export function inspect(p: Piece) {
  const current = claims(ui.desk, p.code).find((l) => l.out)
  const log = ui.desk.events.flatMap(({ command: c, at }) => {
    if (!('code' in c) || c.code !== p.code) return []
    const msg = 'status' in c ? status(c.status) : c.name + ' · ' + c.group
    return [`<li><small>${stamp(at)}</small>${esc(msg)}</li>`]
  })
  modal(
    p.name,
    `${current ? `<div data-custody="${current.id}">${badge(current.end <= now() ? 'late' : 'out')}</div>` : badge(p.status)}
 ${impact(p.code)}<div class="actions">${button('piece:' + p.code, t('Edit piece', '编辑设备'), '', 'edit')}
 ${current ? button('loan:' + current.id, t('Open loan', '查看借出记录') + ' ' + num(current), 'solid') : button('condition:' + p.code, t('Change condition', '调整状态'), 'solid')}</div>
 <h3>${t('Equipment history', '设备历史')}</h3><ol>${log.join('')}</ol>`,
    p.code + ' · ' + p.group,
  )
}
export function printSlip(l: Loan) {
  const area = document.createElement('section')
  area.id = 'slip'
  area.innerHTML = `<h2>GearTern · ${num(l)}</h2><p>${t('Pickup / return', '取还交接单')} · ${status(phase(l, now()))}</p>
 <p>${range(l.start, l.end, true)}</p>${l.items.map((i) => `<p>□ <b>${i.code}</b> · ${esc(i.name)} ${i.back ? ' · ' + status(i.back.status) + ' · ' + stamp(i.back.at, true) : ''}</p>`).join('')}`

  document.body.append(area)
  try {
    window.print()
  } finally {
    area.remove()
  }
}
export function detailFields(l?: Loan) {
  return (
    field(t('Booking title', '预约标题'), 'title', l?.title) +
    `<details ${l?.alias || l?.note ? 'open' : ''}><summary>${t('Private details (optional)', '私密资料（可选）')}</summary>
 ${field(t('Borrower alias', '借用代号'), 'alias', l?.alias, 60, false)}${field(t('Desk note', '工作台备注'), 'note', l?.note, 400, false)}
 <small>${t('Use a short reference. All edits remain in full backups.', '建议使用简短代号。完整备份将保留全部编辑历史。')}</small></details>`
  )
}
