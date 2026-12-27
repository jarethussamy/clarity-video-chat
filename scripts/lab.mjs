// Explicit development command only. Never deployed by the regular build.
import { cp, readFile, writeFile } from 'node:fs/promises'
for (const name of ['lab.html', 'lab.js', 'fixtures.js']) await cp('tests/'+name,'dist/'+name)
const built = await readFile('dist/index.html','utf8')
const anchor = '<script src="config.js">'
if (!built.includes(anchor)) throw new Error('lab: config.js script tag not found in dist/index.html — fixtures anchor moved; fix scripts/lab.mjs')
const page = built.replace(anchor, '<script src="./fixtures.js"></script>' + anchor)
await writeFile('dist/peer.html', page)
