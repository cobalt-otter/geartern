import { availability, candidates, claims, phase, risks, type Loan } from '../domain/desk.ts'
import { camera, icon, mark } from './art.ts'
import {
  app,
  badge,
  button,
  emptyText,
  esc,
  issueList,
  num,
  pieceIcon,
  status,
  updateRegion,
} from './common.ts'
import { date, demo, differentYears, now, range, stamp, t, time, ui, zone } from './state.ts'

const open = (l: Loan) => t('Open ', '打开 ') + l.title
const action = (l: Loan) => button('loan:' + l.id, '', 'ghost', 'arrow', open(l))
function shell() {
  const labels: Record<string, string> = {
    counter: t('Counter', '工作台'),
    bookings: t('Bookings', '预约'),
    equipment: t('Equipment', '设备'),
    kits: t('Kits', '套件'),
    records: t('Records', '记录'),
  }
  return `<header><div class="wrap mast">
 <div class="brand">${mark}GearTern</div>
 <nav aria-label="${t('Workspace', '工作区')}">${Object.entries(labels)
   .map(
     ([k, v]) =>
       `<button data-act="page:${k}" ${ui.page === k ? 'aria-current="page"' : ''}>${icon(k)}${v}</button>`,
   )
   .join('')}</nav>
 <div class="tools">${button('guide', t('Guide', '操作指南'), 'plain', 'guide')}${button('language', t('中文', 'English'), 'lang')}</div>
 </div></header>
 <div class="strip"><div class="wrap line">
 <span class="dot"></span>${demo ? `<b>${t('Interactive demo', '互动演示')}</b><span>${t('Sample data · Changes stay in this tab', '示例数据 · 变更仅在当前标签页有效')}</span>${button('reset', t('Reset demo', '重置演示'), 'plain', 'reset')}` : `<b>${t('Local workstation', '本地工作站')}</b><span>${t('Saved on this computer', '保存在本机')} · v${ui.revision}</span>${button('reload', t('Refresh', '刷新'), 'plain', 'reset')}`}
 </div></div><div id="sync" role="alert"></div>`
}
function heading(title: string, subtitle: string, controls = '') {
  return `<div class="heading"><div><h1>${title}</h1><div class="sub">${subtitle}</div></div><div class="actions">${controls}</div></div>`
}
const newBooking = () => button('book', t('New booking', '新建预约'), 'solid', 'plus')
const newPiece = () => button('piece', t('Add piece', '添加设备'), 'solid', 'plus')
function welcome() {
  return `<section class="card welcome"><div>${camera}</div><h2>${t('Start with one piece', '从一件设备开始')}</h2><p>${t('Give each piece a unique code, then combine pieces into reusable kits.', '给每件设备分配唯一编号，再将它们组合成可重复使用的套件。')}</p>
 <div class="actions">${newPiece()}${demo ? '' : button('example', t('Load example', '载入示例'))}</div></section>`
}
function riskCards(at: number) {
  const d = ui.desk,
    alerts = risks(d, at)
  if (!alerts.length)
    return `<section class="card clear"><div class="hero">${camera}<div class="flag clearflag">${icon('check')}${t('All clear', '状态正常')}</div><h2>${t('No pickups at risk', '没有取件风险')}</h2></div>
 <p>${t('No known shortages for upcoming reservations. Confirm each piece at handoff.', '后续预约暂无已知短缺。交接时请逐件核对。')}</p></section>`
  return alerts
    .map(({ loan, issues }, index) => {
      const parts = issues
        .map(({ code, reason, id }) => {
          const item = loan.items.find((i) => i.code === code)!
          const options = candidates(d, loan, code, at)
          return `<div class="shortage"><span class="tile">${pieceIcon(code)}</span>
  <div class="grow"><b>${esc(item.name)}</b><small><code>${code}</code> · <span class="rust">${status(reason)}${id ? ' #' + id : ''}</span></small>
  <span class="suggest">${options.length ? icon('swap') + t('Available', '可替换') + ' · ' + options[0].code + (options.length > 1 ? ' +' + (options.length - 1) : '') : t('No matching spare', '暂无同组备件')}</span></div>
  ${options.length ? button('swap:' + loan.id + ':' + code, t('Swap', '替换'), 'soft', 'swap', t('Swap ', '替换 ') + code) : button(id ? 'loan:' + id : 'condition:' + code, t('Review', '查看'), '', '', t('Review ', '查看 ') + code)}</div>`
        })
        .join('')
      return `<section class="card risk" data-zone="risk-${loan.id}"><div class="hero">${index === 0 ? camera : ''}<div class="flag">${icon('warn')}${t('Pickup at risk', '取件有风险')}</div>
 <h2>${esc(loan.title)}</h2><p>${num(loan)} · ${esc(loan.kits.map((k) => k.name).join(' + ') || t('Loose pieces', '单件组合'))}</p>
 <div class="hero-time">${icon('clock')}${stamp(loan.start, differentYears(loan.start, loan.end))}</div></div>
 <div class="parts">${parts}</div><div class="card-bottom"><b>${issues.length} ${t(issues.length === 1 ? 'blocker' : 'blockers', '项待解决')}</b>${button('loan:' + loan.id, t('View booking', '查看预约'), 'plain', 'arrow')}</div></section>`
    })
    .join('')
}
function queue(at: number) {
  const d = ui.desk
  const queue = d.loans
    .filter((l) => !l.cancelled && phase(l, at) !== 'closed')
    .sort((a, b) => {
      const rank = (l: Loan) => (l.out ? 0 : at >= l.end ? 1 : 2)
      return rank(a) - rank(b) || (a.out ? a.end : a.start) - (b.out ? b.end : b.start)
    })
  const rows = queue
    .slice(0, 5)
    .map((l) => {
      const state = phase(l, at),
        due = l.out ? l.end : l.start,
        returned = l.items.filter((i) => i.back).length
      const delta = Math.ceil((due - at) / 60000)
      const subtitle = l.out
        ? t(
            `${returned} of ${l.items.length} resolved`,
            `已处理 ${returned} / ${l.items.length} 件`,
          )
        : t(l.items.length + ' pieces', l.items.length + ' 件设备')
      const itemTime =
        delta > 0 && delta <= 60
          ? t('in ' + delta + ' min', delta + ' 分钟后')
          : date(due, false, differentYears(l.start, l.end))
      return `<div class="queue-row">
  <div class="when"><b>${time(due)}</b><small>${itemTime}</small></div>
  <span class="direction ${l.out ? 'return' : ''}">${icon(l.out ? 'back' : 'out')}</span>
  <div class="grow"><small class="kicker">${l.out ? t('Return', '归还') : t('Pickup', '取件')} · ${num(l)}</small>
  <b>${esc(l.title)}</b><small>${subtitle}</small></div>
  <div class="queue-controls">${state === 'late' || state === 'missed' ? badge(state) : ''}${l.out ? button('loan:' + l.id, t('Return pieces', '归还设备'), 'soft') : l.start <= at && at < l.end ? button('loan:' + l.id, t('Pick up', '取件'), 'soft') : button('loan:' + l.id, '', 'ghost', 'arrow', open(l))}</div></div>`
    })
    .join('')
  return `<section class="card queue" data-zone="queue"><div class="card-head"><h2>${t('Desk queue', '交接队列')} <span class="count">${queue.length}</span></h2>${button('page:bookings', t('All bookings', '全部预约'), 'plain', 'arrow')}</div>
 ${rows || emptyText(t('Nothing waiting at the counter.', '暂无交接任务。'))}</section>`
}
function timeline(at: number) {
  const d = ui.desk,
    hour = 3600000
  const codes = [
    ...new Set([
      ...risks(d, at).flatMap((r) => r.loan.items.map((i) => i.code)),
      ...d.allocations.keys(),
      ...d.pieces.keys(),
    ]),
  ].slice(0, 6)
  const ticks = Array.from({ length: 7 }, (_, i) => time(at + i * hour))
  const rows = codes
    .map((code) => {
      const p = d.pieces.get(code)!
      const list = claims(d, code).filter((l) => l.out || l.end > at)
      const blocks = list
        .map((l) => {
          const end = l.out && l.end <= at ? Infinity : l.end
          const x = Math.max(0, ((l.start - at) / hour) * 100)
          const width = Math.min(700, ((end - at) / hour) * 100) - x
          if (width <= 0) return ''
          return `<rect x="${x}" width="${width}" height="16" y="4" rx="3" class="${l.out ? 'taken' : 'reserve'}"/>`
        })
        .join('')
      const label = list.map((l) => num(l) + ' ' + range(l.start, l.end)).join(', ')
      const active = list.find((loan) => loan.out)
      const custody = active ? (active.end <= at ? 'late' : 'out') : p.status
      return `<button class="track" data-act="inspect:${code}" aria-label="${esc(code + ' ' + status(custody) + ' ' + label)}"><code>${code}</code>
  <svg aria-hidden="true" viewBox="0 0 700 24" preserveAspectRatio="none">${blocks}</svg><span>${badge(custody)}</span></button>`
    })
    .join('')
  return `<section class="card timeline"><div class="card-head"><h2>${t('Piece availability', '设备可用性')}</h2><div class="legend"><span>${status('out')}</span><span>${status('held')}</span></div>${button('availability', t('Check dates', '查询时段'), '', 'bookings')}</div>
 <div class="ticks"><span>${t('Next 7h', '未来 7 小时')}</span><div>${ticks.map((x) => '<span>' + x + '</span>').join('')}</div><span>${t('Now', '当前')}</span></div>${rows}</section>`
}
function counter(at: number) {
  return (
    heading(
      t('Loan counter', '借还工作台'),
      `${date(at, true)} <span>·</span> ${time(at)} ${zone}${ui.offset > 0 ? ' · ' + t('Demo clock', '演示时钟') : ''}`,
      ui.desk.pieces.size ? newBooking() : '',
    ) +
    (ui.desk.pieces.size
      ? `<div class="grid"><div class="stack">${riskCards(at)}</div>${queue(at)}</div>${timeline(at)}`
      : welcome())
  )
}
function search() {
  return `<div class="search">${icon('search')}<input type="search" autocomplete="off" aria-label="${t('Filter', '筛选')}" placeholder="${t('Filter by name or code', '按名称或编号筛选')}"></div>`
}
function bookings(at: number) {
  const alerts = new Set(risks(ui.desk, at).map((x) => x.loan.id))
  const rows = [...ui.desk.loans]
    .sort((a, b) => a.start - b.start)
    .map((l) => {
      const state = phase(l, at)
      return `<div class="row" data-loan="${l.id}" data-filter="${esc(l.items.map((i) => i.code).join(' '))}"><code>${num(l)}</code>
  <div class="grow"><b>${esc(l.title)}</b><small>${range(l.start, l.end)}</small><small>${esc(l.kits.map((k) => k.name).join(' + '))} · ${l.items.length} ${t('pieces', '件')}</small></div>
  ${alerts.has(l.id) ? badge('risk') : badge(state)}${action(l)}</div>`
    })
    .join('')
  return (
    heading(
      t('Bookings', '预约'),
      zone +
        ' · ' +
        t('Open a booking for pickup, returns or history.', '打开预约办理取还或查看历史。'),
      button('availability', t('Check dates', '查询时段'), '', 'bookings') + newBooking(),
    ) +
    search() +
    `<section class="card">${rows || emptyText(t('No bookings yet.', '暂无预约。'))}</section>`
  )
}
function equipmentState(code: string, at: number) {
  const loan = claims(ui.desk, code).find((l) => l.out)
  return loan ? (loan.end <= at ? 'late' : 'out') : ui.desk.pieces.get(code)!.status
}
function equipment(at: number) {
  const rows = [...ui.desk.pieces.values()]
    .map((p) => {
      const s = equipmentState(p.code, at)
      return `<div class="row" data-piece="${p.code}" data-filter=""><span class="tile">${pieceIcon(p.code)}</span>
  <div class="grow"><b>${esc(p.name)}</b><small><code>${p.code}</code> · ${esc(p.group)}</small></div>
  ${badge(s)}${button('inspect:' + p.code, '', 'ghost', 'arrow', t('Open ', '打开 ') + p.code)}</div>`
    })
    .join('')
  return (
    heading(
      t('Equipment', '设备'),
      ui.desk.pieces.size +
        t(
          ' tracked pieces · Open a piece to edit or change its condition.',
          ' 件设备 · 打开设备可编辑资料或调整状态。',
        ),
      newPiece(),
    ) +
    search() +
    `<section class="card">${rows || emptyText(t('No pieces yet.', '暂无设备。'))}</section>`
  )
}
function kits() {
  return (
    heading(
      t('Reusable kits', '可复用套件'),
      t('Edits apply to new bookings only.', '编辑仅影响以后的新预约。'),
      button('kit', t('New kit', '新建套件'), 'solid', 'plus'),
    ) +
    `<div class="kit-grid">${
      ui.desk.kits
        .map(
          (
            k,
          ) => `<section class="card kit"><span class="tile">${icon('kits')}</span><h2>${esc(k.name)}</h2>
 ${k.codes.map((c) => `<p><code>${c}</code> · ${esc(ui.desk.pieces.get(c)!.name)}</p>`).join('')}<div class="actions">${button('kit:' + k.id, t('Edit kit', '编辑套件'), '', 'edit')}${button('book:' + k.id, t('Book kit', '预约套件'), 'soft', 'plus')}</div></section>`,
        )
        .join('') ||
      emptyText(t('Add equipment first, then build a kit here.', '先添加设备，然后在此创建套件。'))
    }</div>`
  )
}
function records() {
  const d = ui.desk
  return (
    heading(
      t('Records', '记录'),
      t('Keep private copies in a protected location.', '请在安全位置保存私密副本。'),
    ) +
    `<div class="grid files"><section class="card"><h2>${t('Full backup', '完整备份')}</h2>
 <p>${t('Includes all private aliases, notes and change history in unencrypted JSON. Only restore trusted, unmodified files.', '未加密 JSON 包含私密代号、备注和所有变更历史。仅恢复可信且未经修改的文件。')}</p>
 <div class="actions">${button('backup', t('Download backup', '下载备份'), 'solid', 'down')}${ui.recovery ? button('recovery', t('Download previous ledger', '下载恢复前的记录')) : ''}</div>
 <hr><h2>${t('Restore a backup', '从备份恢复')}</h2><p>${t('Review a v1 file before replacing this ledger. Limit 4 MiB.', '在替换当前记录前检查 v1 文件。上限为 4 MiB。')}</p>
 <label>${t('Choose backup', '选择备份')}<input type="file" accept=".json,application/json"></label></section>
 <section class="card"><h2>${t('Movement report', '借还明细')}</h2><p>${t('One row per booked piece with UTC times and outcomes. Excludes booking titles, aliases and notes. Check equipment names before sharing.', '每件预约设备一行，含 UTC 时间及结果。不含预约标题、代号和备注。分享前请检查设备名称。')}</p>${button('csv', t('Export CSV', '导出 CSV'), '', 'down')}
 <hr><h2>${t('Ledger usage', '记录用量')}</h2><p>${d.events.length.toLocaleString()} / 20,000 ${t('changes', '次变更')} · ${d.itemCount.toLocaleString()} / 50,000 ${t('booked pieces', '件次预约')}</p>
 <p>${t('Open a booking for its full timeline and printable slip.', '打开预约，可查看完整时间线并打印交接单。')}</p></section></div>`
  )
}
export function filterRows(query: string) {
  const key = query.toLowerCase().trim()
  for (const row of app.querySelectorAll<HTMLElement>('[data-filter]')) {
    row.hidden = !(row.textContent + ' ' + row.dataset.filter).toLowerCase().includes(key)
  }
}

// Clock ticks must not reset the header, filter text, modal drafts or navigation position.
export function updatePageTime(at: number) {
  const main = app.querySelector('main')!
  if (ui.page === 'counter') {
    updateRegion(main, counter(at))
  } else if (ui.page === 'bookings' || ui.page === 'equipment') {
    const alerts = new Set(risks(ui.desk, at).map((x) => x.loan.id))
    for (const row of main.querySelectorAll<HTMLElement>('[data-filter]')) {
      const id = Number(row.dataset.loan)
      const code = row.dataset.piece
      const state = code
        ? equipmentState(code, at)
        : alerts.has(id)
          ? 'risk'
          : phase(ui.desk.loans[id - 1], at)
      const pill = row.querySelector('.badge')!
      if (!pill.classList.contains(state)) pill.outerHTML = badge(state)
    }
    filterRows(main.querySelector<HTMLInputElement>('input[type=search]')!.value)
  }
}
export function render() {
  const at = now()
  app.innerHTML =
    shell() +
    '<main class="wrap">' +
    ({ counter, bookings, equipment, kits, records }[ui.page] ?? counter)(at) +
    '</main><footer class="wrap">GearTern 0.1.0 · ' +
    t('Local equipment desk', '本地设备借还台') +
    '</footer>'
  document.documentElement.lang = t('en', 'zh-CN')
  document.title = 'GearTern · ' + t('Equipment desk', '设备借还台')
}
export function availabilityRows(start: number, end: number) {
  return [...ui.desk.pieces.values()]
    .map((p) => {
      const issues = availability(ui.desk, [p.code], start, end, now())
      return `<div class="row"><div class="grow"><b>${esc(p.name)}</b><small>${p.code}</small>${issueList(issues)}</div>${issues.length ? '' : badge('ready')}</div>`
    })
    .join('')
}
