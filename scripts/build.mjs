import { build } from 'esbuild'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { landscape } from './landscape.mjs'

await rm('dist', { force: true, recursive: true })
await mkdir('dist')
await cp('public', 'dist', { recursive: true })
await cp('index.html', 'dist/index.html')
await Promise.all(['inter', 'manrope'].map(f =>
  cp('node_modules/@fontsource-variable/' + f + '/files/' + f + '-latin-wght-normal.woff2', 'dist/' + f + '.woff2')))
const licenses = await Promise.all(['preact', 'lucide', '@fontsource-variable/inter', '@fontsource-variable/manrope'].map(
  name => readFile('node_modules/' + name + '/LICENSE', 'utf8')))
await writeFile('dist/licenses.txt', licenses.join('\n\n'))
await writeFile('dist/lake.svg', landscape())
await build({ entryPoints: ['src/app.jsx'], bundle: true, outfile: 'dist/app.js', jsx: 'automatic',
  jsxImportSource: 'preact', target: ['safari16', 'chrome108', 'firefox110'], minify: true,
  external: ['./lake.svg', './inter.woff2', './manrope.woff2'], legalComments: 'none' })
