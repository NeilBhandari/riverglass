import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { after, chicagoDate } from '../shared/stay.ts'
import { siteOrigin, sitePath, siteEndpoint } from '../shared/origin.ts'

// Additional offline release checks for the built domain, with an optional
// independent CTA archive supplied by the operator. This never deploys.
const { values } = parseArgs({ options: { feed: { type: 'string' }, date: { type: 'string' } } })
const day = values.date ?? chicagoDate()
assert.ok(day && after(day, 0) === day, 'Expected a valid launch date (YYYY-MM-DD)')
const json = (name) => JSON.parse(readFileSync('src/data/' + name + '.json', 'utf8'))
const rail = json('rail'),
  city = json('citywide'),
  transit = json('transit')
assert.equal(rail.feed, city.feed)
assert.equal(rail.feed, transit.feed)
assert.equal(transit.rail, city.rail)
const dates = Object.keys(rail.dates).sort()
assert.ok(
  rail.dates[day]?.length,
  'Refresh the CTA schedule before launch. Last service date ' + dates.at(-1),
)
const hash = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
if (values.feed)
  assert.equal(
    hash(values.feed),
    rail.feed,
    'CTA archive changed. Review and rebuild transit data before launch.',
  )
console.log(
  'CTA calendar',
  dates[0],
  'through',
  dates.at(-1),
  values.feed ? '· supplied archive matches' : '· local snapshots only',
)
if (!rail.dates[after(day, 14)])
  console.warn('Less than two weeks of CTA service dates remain. Schedule a refresh.')
const html = readFileSync('dist-domain/riverglass.html', 'utf8')
assert.ok(
  html.includes(sitePath) && html.includes(siteEndpoint.slice(sitePath.length)),
  'Missing domain API path',
)
assert.ok(
  [
    'Check whole trip',
    'Download offline trip',
    'Optimize whole trip',
    'Check CTA alerts',
    'Find a detour',
    'Jump to detour',
    'Close-up route view',
    'Use my location',
    'Watch remaining CTA rides',
    'Show walking section',
    'Check from this place',
  ].every((label) => html.includes(label)) && !html.includes('https://www.transitchicago.com/api/'),
  'Rebuild the domain version',
)
const roots = ['riverglass-city', 'riverglass-overview', 'riverglass-tiles', 'riverglass-walk']
assert.deepEqual(readdirSync('dist-domain').sort(), [...roots, 'riverglass.html'].sort())
let count = 1
for (const root of roots) {
  const path = 'dist-domain/' + root + '/'
  const files = readdirSync(path)
  assert.ok(files.length > 0)
  for (const name of files) {
    const id = name.match(/-([a-f0-9]{16})\.(?:jpg|bin|json)$/)?.[1]
    assert.equal(hash(path + name).slice(0, 16), id, 'Stale or damaged asset ' + name)
    count++
  }
}
console.log(siteOrigin + sitePath, '·', count, 'local files checked. No deployment performed.')
