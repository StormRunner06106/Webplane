import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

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
const licenses = await Promise.all(
  ['three', '@fontsource/barlow'].map((name) =>
    readFile(resolve('node_modules', name, 'LICENSE'), 'utf8')
  )
)
html = html.replace('</head>', '<!-- Third-party licenses\n' + licenses.join('\n') + '\n-->\n</head>')
// Normalize multiline shader sources and notices for reproducible Git diffs.
html = html.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '')
await writeFile(output, html)
await writeFile('index.html', html)
