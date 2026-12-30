import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { build } from 'vite'
import mission from '../backend/mission.json' with { type: 'json' }
import { packAircraft } from './aircraft.mjs'
import { notices } from './notices.mjs'

const hash = (data) => createHash('sha256').update(data).digest('hex').slice(0, 16)
const data = packAircraft(mission)
const pack = 'assets/aircraft-' + hash(data) + '.bin'
const version = hash(await readFile('src/detail.js'))
await build({
  mode: 'web',
  define: {
    __AIRCRAFT_URL__: JSON.stringify('./' + pack),
    __DETAIL_VERSION__: JSON.stringify(version),
  },
  build: {
    outDir: '../dist/web',
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) return 'engine'
        },
      },
    },
  },
})
await writeFile('dist/web/' + pack, data)
const index = 'dist/web/index.html'
const html = await readFile(index, 'utf8')
const preload = '<link rel="preload" href="./' + pack + '" as="fetch" crossorigin>'
await writeFile(index, await notices(html.replace('</head>', preload + '\n</head>')))
