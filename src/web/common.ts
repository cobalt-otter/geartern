import { conditions, type Issue, type Loan, type Piece } from '../domain/desk.ts'
import { icon } from './art.ts'
import { range, t, ui } from './state.ts'
export const sheet = document.querySelector<HTMLDialogElement>('#sheet')!
export const app = document.querySelector<HTMLElement>('#app')!
export const esc = (x: string | number) =>
  String(x)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
export function button(action: string, label: string, kind = '', glyph = '', aria = '') {
  return `<button type="button" class="${kind}" data-act="${action}" ${aria ? 'aria-label="' + esc(aria) + '"' : ''}>${glyph ? icon(glyph) : ''}${esc(label)}</button>`
}
export const submit = (title: string) => `<button class="solid" type="submit">${title}</button>`
export const num = (l: Loan) => '#' + String(l.id).padStart(3, '0')
export function status(s: string) {
  const labels: Record<string, string> = {
    ready: t('Ready', '可用'),
    service: t('In repair', '维修中'),
    retired: t('Retired', '已退役'),
    lost: t('Lost', '确认丢失'),
    missing: t('Missing', '待找回'),
    held: t('Reserved', '已预约'),
    out: t('Checked out', '已借出'),
    late: t('Overdue', '已逾期'),
    partial: t('Partial return', '部分归还'),
    closed: t('Closed', '已结清'),
    missed: t('Missed pickup', '未取件'),
    cancelled: t('Cancelled', '已取消'),
    risk: t('At risk', '有风险'),
  }
  return labels[s] ?? s
}
export const badge = (s: string) => `<span class="badge ${s}">${status(s)}</span>`
export const emptyText = (msg: string) => `<p class="muted blank">${esc(msg)}</p>`
export const pieceIcon = (code: string) =>
  icon(
    ({ MIC: 'mic', CBL: 'cable', BAT: 'battery', CAM: 'camera' } as Record<string, string>)[
      code.split('-')[0]
    ] ?? 'equipment',
  )
export function issueList(issues: Issue[]) {
  return issues
    .map((x) => {
      const l = x.id ? ui.desk.loans[x.id - 1] : null
      return `<div class="warning"><b>${esc(x.code)}</b> · ${status(x.reason)} ${l ? esc(num(l) + ' ' + l.title + ' · ' + range(l.start, l.end)) : ''}</div>`
    })
    .join('')
}
export function conditionSelect(p: Piece, back = false) {
  return `<label>${t('Condition', '设备状态')}<select name="status">${conditions
    .filter((c) => !back || c !== 'retired')
    .map((c) => `<option value="${c}" ${c === p.status ? 'selected' : ''}>${status(c)}</option>`)
    .join('')}</select></label>`
}
// Never apply maxlength here. Keyboard readers can send a valid prefix followed by more characters.
export function codeField(scan = false) {
  const label = scan ? t('Scan asset code', '扫描资产编号') : t('Asset code', '资产编号')
  const prompt = scan
    ? `autofocus placeholder="${t('Type or scan, then Enter', '输入或扫描后按回车')}"`
    : ''
  return `<label>${label}<input name="code" ${prompt} autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" required></label>`
}
export function field(
  label: string,
  name: string,
  value = '',
  length = 80,
  required = true,
  type = 'text',
) {
  return `<label>${label}<input type="${type}" name="${name}" value="${esc(value)}" maxlength="${length}" ${required ? 'required' : ''} autocomplete="off"></label>`
}
// Refresh read-only regions only. Preserve the same action if its label changes
// and distinguish actions repeated in the queue and on different risk cards.
export function updateRegion(region: HTMLElement, html: string) {
  const next = document.createElement('template')
  next.innerHTML = html
  if (region.innerHTML === next.innerHTML) return
  const active = document.activeElement
  const prior = active instanceof HTMLButtonElement && region.contains(active) ? active : null
  const zone = prior?.closest<HTMLElement>('[data-zone]')?.dataset.zone
  region.replaceChildren(next.content)
  if (!prior) return
  const matches = Array.from(region.querySelectorAll('button')).filter(
    (button) =>
      button.dataset.act === prior.dataset.act &&
      button.closest<HTMLElement>('[data-zone]')?.dataset.zone === zone,
  )
  const same = matches.find(
    (button) => button.getAttribute('aria-label') === prior.getAttribute('aria-label'),
  )
  const fallback = region.closest('dialog') ?? region
  const target = same ?? matches[0] ?? fallback.querySelector('button')
  target?.focus({ preventScroll: true })
}
export function modal(title: string, body: string, sub = '') {
  sheet.setAttribute('aria-label', title)
  sheet.innerHTML = `<div class="sheet-head"><div><h2>${esc(title)}</h2>${sub ? `<small>${esc(sub)}</small>` : ''}</div>${button('close', '', 'ghost', 'close', t('Close', '关闭'))}</div>
 <div class="sheet-body"><div role="alert" id="fault"></div>${body}</div>`
  if (!sheet.open) sheet.showModal()
  sheet.scrollTop = 0
  const target =
    sheet.querySelector<HTMLElement>('[autofocus]') ??
    sheet.querySelector<HTMLElement>('.sheet-head button')
  target?.focus({ preventScroll: true })
}
export function say(message: string) {
  const node = document.getElementById('notice')!
  node.textContent = message
  window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    node.textContent = ''
  }, 3600)
}
let timer = 0
export function message(e: unknown) {
  const errors: Record<string, string> = {
    stale: t(
      'The ledger changed in another tab. Reload before continuing.',
      '另一标签页已更新记录，请重新载入。',
    ),
    access: t(
      'Open the current private link shown in your server terminal.',
      '请打开服务器终端显示的最新私密链接。',
    ),
    window: t(
      'Check your pickup and due times. The due time must be in the future.',
      '请检查取还时间。应还时间须在未来。',
    ),
    collision: t(
      'A requested piece is unavailable. Check the dates and conflicts.',
      '所选时段有设备冲突，请检查时间和设备。',
    ),
    duplicate: t(
      'Duplicate code, kit name or overlapping selection.',
      '编号、套件名称或选择的设备重复。',
    ),
    code: t(
      'Use 1–32 ASCII characters without spaces. Start with a letter or digit, then use letters, digits, dots, underscores or hyphens.',
      '编号为 1–32 位半角英文字母或数字，不含空格。首位后还可用点号、下划线或短横线。',
    ),
    size: t('Select 1–64 distinct pieces.', '请选择 1–64 件不同的设备。'),
    clock: t(
      'Check the clock. Use an unambiguous local time in 2000–2099, after the last change.',
      '请核对时钟，时间应在 2000–2099 年之间，晚于上次变更，并避开夏令时歧义。',
    ),
    scan: t(
      'That piece is already scanned, resolved or outside this booking.',
      '设备已扫描、已处理或不属于本预约。',
    ),
    invalid: t(
      'Invalid data. Check the fields or use an unmodified GearTern v1 backup.',
      '数据有误。请检查填写的字段或使用未经修改的 GearTern v1 备份。',
    ),
    oversizedBackup: t(
      'This backup file exceeds the 4 MiB upload limit. The current ledger is unchanged.',
      '备份文件超过 4 MiB 上传上限。当前记录未更改。',
    ),
    full: t(
      'Ledger limit reached. Export a backup and review the limits before proceeding.',
      '记录已达上限，请导出备份并查看容量说明。',
    ),
  }
  return (
    errors[e instanceof Error ? e.message : ''] ??
    t(
      'Could not confirm the change. Reopen the private link and check the ledger before retrying.',
      '无法确认变更。请重新打开私密链接，核实记录后再试。',
    )
  )
}
export function fault(e: unknown) {
  const msg = message(e)
  if (!sheet.open) modal(t('Check the desk', '请检查工作台'), '')
  const node = document.getElementById('fault')!
  node.innerHTML =
    esc(msg) + (ui.stale ? button('reload', t('Reload ledger', '重新载入'), 'solid') : '')
  node.scrollIntoView({ block: 'nearest' })
}
