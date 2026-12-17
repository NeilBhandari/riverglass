// Rebuild the public coverage table using the same filtering as the guide.
// The check can run without browser APIs, provider credentials or external data.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import areas from '../src/data/areas.json' with { type: 'json' }
import city from '../src/data/citywide.json' with { type: 'json' }
globalThis.__CITY_PACK__ = gzipSync(JSON.stringify(city)).toString('base64')
const { areaOf, browsable, rawHours, installGuide, sectionOf, sections } =
  await import('../src/guide.ts')
const { extraPlaces } = await import('../src/cityData.ts')
const { city: district } = await import('../src/district.ts')
const { venueInfo } = await import('../src/venueInfo.ts')
const { getItem } = await import('../src/discovery.ts')
const { parseWeek } = await import('../src/hours.ts')
installGuide(readFileSync('public/riverglass-city/' + city.guide))
const empty = () => Array(7).fill(0)
const counts = new Map([...Object.keys(areas), ''].map((a) => [a, empty()]))
const total = empty()
const village = empty()
const ids = new Set()
for (const { id } of [...district.places, ...extraPlaces.values()]) {
  const item = getItem(id)
  const section = sectionOf(item)
  if (!section || !browsable(item)) continue
  assert.ok(!ids.has(id))
  ids.add(id)
  const metrics = areaOf(item) === 'Norridge' ? village : counts.get(areaOf(item))
  assert.ok(metrics, areaOf(item))
  for (const row of metrics === village ? [village] : [total, metrics]) {
    row[sections.indexOf(section)]++
    row[4]++
    if (venueInfo(id)?.url) row[5]++
    if (rawHours(id) && parseWeek(rawHours(id))) row[6]++
  }
}
assert.equal(counts.size, 78)
assert.ok([...counts].every(([area, row]) => !area || row[5] > 0))
const lines = [
  '# Chicago guide coverage',
  '',
  'The citywide Guide lists ' +
    total[4].toLocaleString('en-US') +
    ' places. All 77 community areas have at least one entry linked to a public directory. The 21 neighborhood shortcuts overlap these community areas and are excluded from the totals.',
  '',
  'Each listing counts once. The two rightmost columns are subsets of the total.',
  '',
  '- **Public source** counts matches to the [Park District](https://www.chicagoparkdistrict.com/park-finder), [library directory](https://data.cityofchicago.org/d/x8fc-8rcq), [Mural Registry](https://data.cityofchicago.org/d/we8h-apcf) or [landmark inventory](https://data.cityofchicago.org/d/uct4-hrvh). A link does not confirm present access.',
  '- **Weekly hours** counts regular schedules the app can read from [OpenStreetMap](https://www.openstreetmap.org/copyright) and the library directory. This excludes manually added visitor notes and special opening dates. Check the venue before visiting.',
  '- **Unassigned** includes pins without a community area. Search also covers specialist shops and services outside the four Guide tabs.',
  '',
  '| Community area | Food | Sights | Stays | Experiences | Total | Public source | Weekly hours |',
  '|---|---:|---:|---:|---:|---:|---:|---:|',
  ...[...counts].map(([a, values]) => '| ' + (a || 'Unassigned') + ' | ' + values.join(' | ') + ' |'),
  '| **Chicago** | ' + total.map((t) => '**' + t + '**').join(' | ') + ' |',
  '| Norridge (separate village) | ' + village.join(' | ') + ' |',
  '| **All locations** | ' + total.map((t, i) => '**' + (t + village[i]) + '**').join(' | ') + ' |',
  '',
  'Rebuild this table from the bundled guide with `node --experimental-strip-types scripts/coverage.mjs`.',
  '',
]
writeFileSync('COVERAGE.md', lines.join('\n'))
console.log('Coverage verified for 77 areas', total)
