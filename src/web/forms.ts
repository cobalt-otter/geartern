import { availability, check, type Kit, type Loan, type Piece } from '../domain/desk.ts'
import { button, codeField, esc, field, issueList, modal, submit } from './common.ts'
import { detailFields } from './loan.ts'
import { availabilityRows } from './pages.ts'
import { demo, instant, local, now, t, ui, zone } from './state.ts'

export const value = (data: FormData, key: string) => String(data.get(key) ?? '').trim()
export function readCode(data: FormData) {
  // Validate before trimming or case conversion. For example, uppercasing ß would match SS.
  const raw = data.get('code')
  check(typeof raw === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,31}$/.test(raw), 'code')
  return raw.toUpperCase()
}
export const details = (data: FormData) => ({
  title: value(data, 'title'),
  note: value(data, 'note'),
  alias: value(data, 'alias'),
})
export const selection = (data: FormData) => ({
  codes: data.getAll('codes').map(String),
  kits: data.getAll('kits').map(Number),
})
export function span(data: FormData) {
  const start = instant(value(data, 'start')),
    end = instant(value(data, 'end'))
  check(start < end && end > now(), 'window')
  return { start, end }
}
function dates(l?: Loan) {
  return `<div class="two">${field(t('Pickup', '取件时间'), 'start', local(l?.start ?? now()), 16, true, 'datetime-local')}${field(t('Due', '应还时间'), 'end', local(l?.end ?? now() + 7200000), 16, true, 'datetime-local')}</div><small>${zone} · ${t('End time is exclusive.', '不含结束时刻。')}</small>`
}
function pieces(selected: string[] = []) {
  return `<fieldset><legend>${t('Individual pieces', '单件设备')}</legend><div class="picks">${[...ui.desk.pieces.values()].map((p) => `<label class="option"><input type="checkbox" name="codes" value="${p.code}" ${selected.includes(p.code) ? 'checked' : ''}><code>${p.code}</code>${esc(p.name)}</label>`).join('')}</div></fieldset>`
}
function kits(id: number) {
  return ui.desk.kits.length
    ? `<fieldset><legend>${t('Kits', '套件')}</legend>${ui.desk.kits.map((k) => `<label class="option"><input type="checkbox" name="kits" value="${k.id}" ${id === k.id ? 'checked' : ''}><span>${esc(k.name)}<small>${k.codes.join(' · ')}</small></span></label>`).join('')}</fieldset>`
    : ''
}
export function preview(form: HTMLFormElement) {
  const target = form.querySelector<HTMLElement>('#preview')
  if (!target) return
  const data = new FormData(form)
  try {
    const { start, end } = span(data)
    const [action, id] = form.dataset.form!.split(':')
    if (action === 'availability') {
      target.innerHTML = availabilityRows(start, end)
      return
    }
    const { codes, kits } = selection(data)
    const existing = action === 'move' ? ui.desk.loans[Number(id) - 1] : undefined
    const all = existing
      ? existing.items.map((i) => i.code)
      : [...kits.flatMap((k) => ui.desk.kits[k - 1].codes), ...codes]
    const duplicates = all.filter((c, i) => all.indexOf(c) !== i)
    const collisions = availability(ui.desk, [...new Set(all)], start, end, now(), existing?.id)
    target.innerHTML = duplicates.length
      ? `<div class="warning">${t('Selected twice', '重复选择')} · ${duplicates.join(', ')}</div>`
      : collisions.length
        ? issueList(collisions)
        : `<div class="impact">${all.length ? all.length + t(' pieces available', ' 件设备可用') : t('Select at least one piece or kit.', '请至少选择一件设备或一个套件。')}</div>`
  } catch {
    target.innerHTML = `<div class="warning">${t('Check dates and local times.', '请检查日期和本地时间。')}</div>`
  }
}
function timed(title: string, action: string, body = '', save = '') {
  modal(
    title,
    `<form data-form="${action}">${body}<div id="preview" aria-live="polite"></div>${save ? submit(save) : ''}</form>`,
  )
  preview(document.querySelector('#sheet form')!)
}
export function booking(id: number) {
  if (!ui.desk.pieces.size) {
    pieceForm()
    return
  }
  timed(
    t('New booking', '新建预约'),
    'book',
    detailFields() + dates() + kits(id) + pieces(),
    t('Reserve all', '确认预约'),
  )
}
export function move(l: Loan) {
  timed(t('Reschedule', '改期'), 'move:' + l.id, dates(l), t('Save dates', '保存时间'))
}
export function availabilityDialog() {
  timed(t('Check availability', '查询可用性'), 'availability', dates())
}
export function pieceForm(p?: Piece) {
  const groups = [...new Set([...ui.desk.pieces.values()].map((x) => x.group))]
  modal(
    p ? t('Edit piece', '编辑设备') : t('Add piece', '添加设备'),
    `<form data-form="piece:${p?.code ?? ''}">
 ${p ? `<code>${p.code}</code>` : codeField() + '<small>' + t('Permanent · A–Z, 0–9, dot, underscore or hyphen.', '永久编号 · 字母、数字、点、下划线或短横线。') + '</small>'}
 ${field(t('Name', '名称'), 'name', p?.name)}
 <label>${t('Replacement group', '替换组')}<input name="group" list="groups" maxlength="40" required value="${esc(p?.group ?? '')}"></label>
 <datalist id="groups">${groups.map((g) => `<option value="${esc(g)}"></option>`).join('')}</datalist>
 <small>${t('Use exactly the same group for interchangeable pieces. Existing reservations keep their original names and groups.', '可互换设备须使用完全相同的组名。已有预约会保留原名称和组名。')}</small>
 ${submit(t('Save piece', '保存设备'))}</form>`,
  )
}
export function kitForm(k?: Kit) {
  if (!ui.desk.pieces.size) {
    pieceForm()
    return
  }
  modal(
    k ? t('Edit kit', '编辑套件') : t('New kit', '新建套件'),
    `<form data-form="kit:${k?.id ?? 0}">${field(t('Kit name', '套件名称'), 'name', k?.name)}${pieces(k?.codes)}${submit(t('Save kit', '保存套件'))}</form>`,
  )
}
export function guide() {
  modal(
    t('Counter guide', '操作指南'),
    `
 ${demo ? `<p>${t('Practice with synthetic data only. Reloading closes this temporary desk.', '请仅使用虚构数据。刷新页面会清空本次演示变更。')}</p>` : ''}
 <h3>${t('Photography club walkthrough', '摄影社交接演练')}</h3>
 <ol><li>${t('Open Return pieces for Harbor interviews. Type BAT-01 and press Enter. Inspect it, then record a Ready return.', '在 Harbor interviews 中选择归还设备，输入 BAT-01 并按回车。查验后选择可用并确认归还。')}</li>
 <li>${t('Swap the damaged MIC-01 for MIC-02 on Night market. This changes just that reservation.', '在 Night market 中用 MIC-02 替换受损的 MIC-01。只有此预约会改变。')}</li>
 <li>${t('There is no spare cable. In this example the crew finds CBL-01 in a side pocket. Review it and set Ready after inspection.', '没有备用线缆。假设组员在侧袋找到了 CBL-01，查看设备并查验，确认无误后设为可用。')}</li>
 <li>${demo ? t('Open Night market, jump to pickup, scan or tick every piece, then check out all. Reset to try again.', '打开 Night market，跳到取件时间，扫描或勾选每一件设备并全部借出。可重置后重试。') : t('At pickup time open the booking. Scan or tick each piece, then check out all.', '取件时打开预约。扫描或勾选每一件设备后全部借出。')}</li></ol>
 <h3>${t('Desk rules', '工作台规则')}</h3>
 <p>${t('Use a keyboard scanner that sends Enter. Overdue pieces block later loans until resolved. Missed reservations remain in history. Equipment changes never rewrite earlier records.', '使用自动发送回车的键盘扫描枪。逾期设备会阻止后续借出，直至处理完毕。未取件预约保留在历史中。设备变更不会改写旧记录。')}</p>
 ${button('close', t('Got it', '知道了'), 'solid')}`,
  )
}
