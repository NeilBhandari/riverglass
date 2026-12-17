import test from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { gzipSync, gunzipSync } from 'node:zlib'
import { regionalRouter } from '../src/regionalRouting.ts'
import city from '../src/data/citywide.json' with { type: 'json' }
import streets from '../src/data/streets.json' with { type: 'json' }
import transit from '../src/data/transit.json' with { type: 'json' }
import areas from '../src/data/areas.json' with { type: 'json' }
import { villages, areaNames } from '../shared/areas.ts'

globalThis.__CITY_PACK__ = gzipSync(JSON.stringify(city)).toString('base64')
const { installGuide, areaOf, within, preferences, sectionOf } = await import('../src/guide.ts')
const read = (name) => new Uint8Array(readFileSync('public/riverglass-city/' + name))
installGuide(read(city.guide))
const { villagePlaces, streetApproaches, regionalPair } = await import('../src/cityData.ts')
const { getItem, searchIds, hotels } = await import('../src/discovery.ts')
const town = 'node/153359389',
  mall = 'way/1566949140',
  cinema = 'way/550785988',
  park = 'way/822781715'
test('Norridge is a separate village with a searchable town pin, sights, experiences, food and lodging', () => {
  assert.equal(Object.keys(areas).length, 77)
  assert.ok(!Object.hasOwn(areas, 'Norridge') && areaNames.includes('Norridge'))
  assert.deepEqual(villages.Norridge, getItem(town).point)
  assert.equal(preferences('Find me a café in Norridge').area, 'Norridge')
  assert.equal(searchIds('Norridge')[0], town)
  assert.ok(searchIds('Harlem Irving Plaza').includes(mall))
  assert.ok(hotels.some((h) => within(h, 'Norridge')))
  const items = villagePlaces.map((p) => getItem(p.id))
  assert.equal(new Set(items.map((i) => i.id)).size, 50)
  assert.ok(items.every((i) => areaOf(i) === 'Norridge' && within(i, 'Norridge')))
  assert.equal(items.filter(sectionOf).length, 49)
  assert.equal(sectionOf(getItem(park)), 'Sights')
  assert.equal(sectionOf(getItem(cinema)), 'Experiences')
  const tile = JSON.parse(gunzipSync(read(city.sections['-14_-7'][0])))
  assert.ok(tile.b.length > 500 && tile.roads.length > 100)
})

test('Norridge pins share local walking tiles and connect to CTA and airport roads', async () => {
  const ids = [...Object.keys(streets.anchors), ...city.places.map((r) => r[0])]
  const pins = villagePlaces.map((p) => [p.id, streetApproaches.get(p.id) ?? p.point])
  assert.ok(pins.every(([id]) => !ids.includes(id)))
  assert.equal(streetApproaches.size, 4)
  const files = []
  const route = regionalRouter({ ...city, ...transit, ids, pins }, async (f) => {
    files.push(f)
    return read(f)
  })
  const run = (a, b, m) => route([a, b, m, '2026-12-17', 540], new AbortController().signal)
  for (const [id] of pins) {
    if (id === town) continue
    assert.ok(regionalPair(town, id))
    assert.ok((await run(town, id, 'walk'))?.points.length, id)
  }
  assert.ok(files.length <= 4 && !files.includes(city.walk))
  const bus = await run(mall, cinema, 'bus')
  assert.match(bus.rides[0].line, /#90 Harlem/)
  assert.ok((await run(park, mall, 'bike')).meters > 300)
  const drive = await run('station/40890', mall, 'drive')
  assert.ok(drive.meters > 6500 && drive.points.length > 10)
})
