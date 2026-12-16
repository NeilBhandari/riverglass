import { cityFiles } from './city-assets.mjs'
import { createHash } from 'node:crypto'
import { build } from 'vite'
import { readdirSync, readFileSync, renameSync } from 'node:fs'

// Package the HTML and content-addressed tiles together.
// This command never deploys or writes to the portfolio itself.
await build({ mode: 'domain', build: { outDir: 'dist-domain' } })
const files = readdirSync('dist-domain')
if (
  files.length !== 5 ||
  !['index.html', 'riverglass-tiles', 'riverglass-walk', 'riverglass-overview', 'riverglass-city'].every(
    (f) => files.includes(f),
  )
)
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
const overview = readdirSync('dist-domain/riverglass-overview')
if (!overview.some((f) => f.endsWith('.bin')) || overview.filter((f) => f.endsWith('.jpg')).length !== 4)
  throw Error('Incomplete overview assets')
for (const name of overview) {
  const data = readFileSync('dist-domain/riverglass-overview/' + name)
  const hash = createHash('sha256').update(data).digest('hex').slice(0, 16)
  if (/^photo-[0-3]-[0-9a-f]{16}\.jpg$/.test(name)) {
    if (!name.endsWith('-' + hash + '.jpg') || data.length > 64 * 1024)
      throw Error('Invalid landmark image')
    continue
  }
  if (
    !/^-?\d+_-?\d+-[0-9a-f]{16}\.bin$/.test(name) ||
    data.length > 128 * 1024 ||
    !name.endsWith('-' + hash + '.bin')
  )
    throw Error('Invalid overview asset')
}
const walkFiles = readdirSync('dist-domain/riverglass-walk')
if (
  !walkFiles.length ||
  walkFiles.some(
    (name) =>
      !/^(streets|origins|roads|rail)-[0-9_-]+-[0-9a-f]{16}[.]bin$/.test(name) ||
      readFileSync('dist-domain/riverglass-walk/' + name).length >
        (/^(roads|rail)-/.test(name) ? 512 : 128) * 1024,
  )
)
  throw Error('Unexpected walking section')
const expectedCity = new Set(cityFiles())
const actualCity = readdirSync('dist-domain/riverglass-city')
if (
  expectedCity.size !== actualCity.length ||
  actualCity.length + overview.length + walkFiles.length + expected.length + 1 > 20000
)
  throw Error('City asset count')
for (const file of actualCity) {
  const raw = readFileSync('dist-domain/riverglass-city/' + file)
  if (
    !expectedCity.has(file) ||
    !file.endsWith('-' + createHash('sha256').update(raw).digest('hex').slice(0, 16) + '.bin') ||
    raw.length > 25 * 1024 * 1024
  )
    throw Error('Invalid city asset ' + file)
}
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
