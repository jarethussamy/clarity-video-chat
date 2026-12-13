// Explicit development command only. Never deployed by the regular build.
import { cp, readFile, writeFile } from 'node:fs/promises'
for (const name of ['lab.html', 'lab.js', 'fixtures.js']) await cp('tests/'+name,'dist/'+name)
const page = (await readFile('dist/index.html','utf8')).replace('<script defer','<script src="./fixtures.js"></script><script defer')
await writeFile('dist/peer.html', page)
