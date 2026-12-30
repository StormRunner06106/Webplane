import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
export async function notices(html) {
  const licenses = await Promise.all(
    ['three', '@fontsource/barlow'].map((name) =>
      readFile(resolve('node_modules', name, 'LICENSE'), 'utf8')
    )
  )
  html = html.replace(
    '</head>',
    '<!-- Third-party licenses\n' + licenses.join('\n') + '\n-->\n</head>'
  )
  // Normalize multiline shader sources and notices for reproducible Git diffs.
  return html.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '')
}
