const lines: Record<string, string> = {
  counter: 'M3 5h18v5H3zM3 14h7v6H3zM14 14h7v6h-7z',
  bookings: 'M5 5h14a2 2 0 0 1 2 2v13H3V7a2 2 0 0 1 2-2M7 3v4m10-4v4M3 10h18M7 14h3m4 0h3',
  equipment: 'M12 2 2.5 7v10l9.5 5 9.5-5V7zM3 7l9 5 9-5M12 12v10M7 5l9.5 5',
  kits: 'M3 7h18v13H3zM8 7V4h8v3M3 12h18M8 11v3m8-3v3',
  records: 'M6 3h9l4 4v14H5V3zM14 3v5h5M9 12h6m-6 4h5',
  reset: 'M3 11a9 9 0 1 1 2 7M3 5v6h6',
  plus: 'M12 4v16M4 12h16',
  close: 'M5 5l14 14M5 19 19 5',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  swap: 'M3 7h17l-4-4m4 14H3l4 4',
  back: 'M19 5v8a3 3 0 0 1-3 3H4m5-5-5 5 5 5',
  out: 'M5 18V9a2 2 0 0 1 2-2h13m-5-5 5 5-5 5',
  check: 'M4 12l5 5L20 6',
  warn: 'M10 4a2.3 2.3 0 0 1 4 0l8 14q1 2-2 2H4q-3 0-2-2zM12 9v4m0 3v.1',
  guide: 'M3 5q5-2 9 1 4-3 9-1v14q-4-2-9 1-4-3-9-1zM12 6v14',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  mic: 'M8 6a4 4 0 0 1 8 0v5a4 4 0 0 1-8 0zM5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8',
  cable:
    'M5 8v6a5 5 0 0 0 10 0v-4a3 3 0 0 1 6 0v3M3 4h4v4H3zM4 2v2M6 2v2M19 13h4v4h-4zM20 17v2m2-2v2',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  battery: 'M7 5h10v16H7zM10 2h4M8 15h8',
  print: 'M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6z',
  down: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  edit: 'm4 15 12-12 5 5-12 12-6 1zM13 6l5 5',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1',
  scan: 'M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5m4-8v8m4-8v8m3-8v8m3-8v8',
}
export const icon = (key: string) =>
  `<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${lines[key] ?? lines.equipment}"/></svg>`
export const mark = `<svg viewBox="0 0 46 38" aria-hidden="true" width="41" height="36"><path d="M1 19 22 13 39 1 30 16 45 12 35 20 24 22 9 36 15 23 5 26 10 21Z" fill="#dafa74"/><path d="M1 2 22 13 15 17Z" fill="#fff"/><path d="M24 22 35 20 29 24Z" fill="#fff"/></svg>`
// Original line drawing for the handoff card.
export const camera = `<svg class="camera-art" viewBox="0 0 250 176" fill="none" aria-hidden="true">
<g stroke="#89ad96" opacity=".62"><ellipse rx="119" ry="49" transform="translate(134 93) rotate(-28)" stroke-dasharray="4 5"/><path d="M40 56h8m-4-4v8m149-34h16m-8-8v16M78 148h10m-5-5v10"/></g>
<g transform="translate(49 26) rotate(-11 83 57)" stroke="#cdf490" stroke-width="1.8" stroke-linejoin="round">
<path d="M12 46 41 27l24-1 11-13h42l6 10h33l10 10v66l-22 15H17Z" fill="#53806b"/>
<path d="M15 44h42l9-16h42l8 13h28v72H15Z" fill="#1e493e"/>
<path d="M16 59h128m-61-31 15-15m10 15 10-15m-4 27 17-15m13 16 18-13M144 58l22-13M31 31h19v8H31z" />
<rect x="10" y="45" width="31" height="70" rx="7" fill="#375f4b"/><rect x="16" y="50" width="17" height="7" rx="3" fill="#dbfc82"/>
<path d="M18 68v36m6-36v36m6-36v36m6-36v36" opacity=".55"/>
<circle cx="94" cy="81" r="38" fill="#628c68"/><circle cx="85" cy="85" r="38" fill="#12392f"/><circle cx="85" cy="85" r="33" stroke-dasharray="1 3" stroke-width="4"/><circle cx="85" cy="85" r="27" fill="#416f5b"/>
<circle cx="85" cy="85" r="18" fill="#12392f"/><circle cx="80" cy="79" r="6" fill="#dcf887"/><path d="M92 94a12 12 0 0 0 5-11M79 36h19m22 14h14"/>
</g>
<path d="M44 95q1 12 12 12-11 1-12 13-1-12-12-13 11 0 12-12M221 109q1 8 8 8-7 1-8 9-1-8-8-9 7 0 8-8" fill="#e7fc9d"/></svg>`
