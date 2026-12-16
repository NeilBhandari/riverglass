import { build } from 'vite'
import { readdirSync, readFileSync, renameSync } from 'node:fs'

// Package the HTML and content-addressed tiles together.
// This command never deploys or writes to the portfolio itself.
await build({ mode: 'domain', build: { outDir: 'dist-domain' } })
const files = readdirSync('dist-domain')
if (files.length !== 3 || !files.includes('index.html') || !files.includes('riverglass-tiles'))
  throw Error('Unexpected domain assets.')
const manifest = JSON.parse(readFileSync('src/data/neighborhoods.json', 'utf8'))
const expected = Object.values(manifest.tiles)
if (readdirSync('dist-domain/riverglass-tiles').length !== expected.length) throw Error('Stale tiles')
for (const { file, bytes } of expected) {
  if (
    !/^-?\d+_-?\d+-[0-9a-f]{16}\.json$/.test(file) ||
    bytes > 25 * 1024 * 1024 ||
    readFileSync('dist-domain/riverglass-tiles/' + file).length !== bytes
  )
    throw Error('Invalid detail asset')
}
const walkFiles = readdirSync('dist-domain/riverglass-walk')
if (
  !walkFiles.length ||
  walkFiles.some(
    (name) =>
      !/^(streets|origins)-[0-9_-]+-[0-9a-f]{16}[.]bin$/.test(name) ||
      readFileSync('dist-domain/riverglass-walk/' + name).length > 128 * 1024,
  )
)
  throw Error('Unexpected walking section')
const html = readFileSync('dist-domain/index.html')
if (html.length > 25 * 1024 * 1024)
  throw Error('Split the map data before publishing. Static assets must fit in 25 MiB.')
if (
  /(?:gsk_|gh[pousr]_|github_pat_)[a-zA-Z0-9_-]{20,}|GROQ_API_KEY|CF_AI_TOKEN|LITEAPI_SANDBOX_KEY/.test(
    html.toString(),
  )
)
  throw Error('Unexpected private settings in the site build.')
renameSync('dist-domain/index.html', 'dist-domain/riverglass.html')
console.log('Prepared dist-domain/riverglass.html for https://neilbhandari.net/riverglass')
