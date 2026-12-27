import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

const hash = (x) => "'sha256-" + createHash('sha256').update(x).digest('base64') + "'"
const license = (await readFile('LICENSE', 'utf8')).trim()
const css = await readFile('src/web/style.css', 'utf8')
async function ui(demo) {
  const bundle = await build({
    entryPoints: ['src/web/main.ts'],
    bundle: true,
    write: false,
    minify: true,
    target: 'es2022',
    define: { DEMO: String(demo) },
  })
  const js = bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
  const policy = `default-src 'none'; script-src ${hash(js)}; style-src ${hash(css)}; img-src data:; connect-src '${demo ? 'none' : 'self'}'; base-uri 'none'; form-action 'none'; object-src 'none'`
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer">
<!--
${license}
-->
<title>GearTern · Equipment desk</title><link rel="icon" href="data:,"><style>${css}</style></head>
<body><div id="app"></div><dialog id="sheet"></dialog><div id="notice" role="status"></div><noscript>Enable JavaScript to run GearTern. 请启用 JavaScript。</noscript><script>${js}</script></body></html>\n`
  return { policy, html }
}
for (const dir of ['site', 'portable', 'dist']) await mkdir(dir, { recursive: true })
const demo = await ui(true)
for (const file of ['site/index.html', 'portable/geartern.html']) await writeFile(file, demo.html)
const server = await ui(false)
await build({
  entryPoints: ['src/server/main.ts'],
  outfile: 'dist/geartern.mjs',
  bundle: true,
  platform: 'node',
  target: 'node22.18',
  format: 'esm',
  banner: { js: '/*\n' + license + '\n*/' },
  define: { HTML: JSON.stringify(server.html), POLICY: JSON.stringify(server.policy) },
})
