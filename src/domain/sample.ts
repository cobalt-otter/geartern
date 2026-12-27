import { apply, empty, type Command } from './desk.ts'
const minute = 60000
export function sample(now: number) {
  const base = Math.floor(now / minute) * minute
  let d = empty()
  const put = (command: Command, offset = -240) => {
    d = apply(d, command, base + offset * minute)
  }
  for (const [code, name, group] of [
    ['CAM-01', 'Mirrorless camera', 'Camera'],
    ['MIC-01', 'Shotgun microphone', 'Shotgun'],
    ['CBL-01', 'Coiled XLR cable', 'XLR'],
    ['BAT-01', 'Battery pack', 'Power'],
    ['MIC-02', 'Compact shotgun', 'Shotgun'],
    ['CAM-02', 'Studio camera', 'Camera'],
    ['TRI-01', 'Travel tripod', 'Support'],
    ['LED-01', 'Pocket light', 'LED'],
    ['REC-01', 'Stereo recorder', 'Recorder'],
    ['LNS-01', 'Portrait lens', 'Glass'],
    ['TRI-02', 'Studio tripod', 'Support'],
    ['LED-02', 'Panel light', 'LED'],
  ])
    put({ type: 'piece', name, group, code })
  const kits = [
    ['Field interview', 'CAM-01', 'MIC-01', 'CBL-01', 'BAT-01'],
    ['Street portraits', 'CAM-02', 'TRI-01', 'LNS-01'],
    ['Tabletop light', 'LED-01', 'TRI-02'],
  ]
  for (const [name, ...codes] of kits) put({ type: 'kit', id: 0, name, codes })
  function shoot(title: string, kit: number, start: number, end: number) {
    put({
      type: 'book',
      title,
      kits: [kit],
      codes: [],
      alias: '',
      note: '',
      start: base + start * minute,
      end: base + end * minute,
    })
  }
  shoot('Harbor interviews', 1, -180, 25)
  shoot('Night market', 1, 45, 225)
  shoot('Portrait walk', 2, -15, 100)
  shoot('Still life workshop', 3, 160, 285)
  put({ type: 'out', id: 1, codes: kits[0].slice(1) }, -167)
  put({ type: 'back', id: 1, code: 'CAM-01', status: 'ready' }, -12)
  put({ type: 'back', id: 1, code: 'MIC-01', status: 'service' }, -8)
  put({ type: 'back', id: 1, code: 'CBL-01', status: 'missing' }, -5)
  return d
}
