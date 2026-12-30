import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { notices } from './notices.mjs'

// Keep the playable release portable, even over file:// with no server.
const output = resolve('dist/index.html')
let html = await readFile(output, 'utf8')
const script = html.match(/<script [^>]*src="([^"]+)"[^>]*><\/script>/)
const style = html.match(/<link [^>]*href="([^"]+\.css)"[^>]*>/)
const [js, css] = await Promise.all(
  [script[1], style[1]].map((path) => readFile(resolve('dist', path), 'utf8'))
)
html = html
  .replace(style[0], () => '<style>' + css + '</style>')
  .replace(
    script[0],
    () => '<script type="module">' + js.replace(/<\/script/gi, '<\\/script') + '</script>'
  )
html = await notices(html)
await writeFile(output, html)
await writeFile('index.html', html)
