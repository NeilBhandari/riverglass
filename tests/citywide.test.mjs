import test from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { regionalRouter, network } from '../src/regionalRouting.ts'
import { overviewAssets, packSurfaces } from '../scripts/overview-assets.mjs'
import { unpackSurfaces, unpackRoads } from '../src/district.ts'
import region from '../src/data/citywide.json' with { type: 'json' }
import streets from '../src/data/streets.json' with { type: 'json' }
import { additions } from '../src/venues.ts'
import areas from '../src/data/areas.json' with { type: 'json' }

const raw = (name) => new Uint8Array(readFileSync('public/riverglass-city/' + name))
const ids = [...Object.keys(streets.anchors), ...region.places.map((p) => p[0])]
const index = { ...region, ids }
function fixture(pins = []) {
  let bytes = 0
  const files = []
  const route = regionalRouter({ ...index, pins }, async (name) => {
    const data = raw(name)
    bytes += data.length
    files.push(name)
    return data
  })
  const signal = new AbortController().signal
  return {
    files,
    size: () => bytes,
    run: (from, to, mode) => route([from, to, mode, '2026-12-16', 540], signal),
  }
}
test('new destinations use nearby streets, local walking tiles and real station access', async () => {
  const pins = additions.map(({ id, point }) => [id, point])
  const shop = 'visit/scratchpad-chicago',
    shelter = 'visit/reading-buddies',
    cafe = 'way/210326664'
  assert.ok(!ids.includes(shop) && !ids.includes(shelter))
  const f = fixture(pins)
  const walk = await f.run(cafe, shop, 'walk')
  assert.equal(walk.minutes, 11)
  assert.ok(walk.meters > 700 && walk.meters < 850)
  assert.ok(f.files.length === 2 && !f.files.includes(index.walk))
  const train = await f.run(shop, shelter, 'train')
  assert.ok(train.rides.length && train.walkMinutes > 0)
  assert.deepEqual(train.points[0], walk.points.at(-1))
  assert.ok(!f.files.includes(index.walk) && !f.files.includes(index.road))
  for (const mode of ['bike', 'drive']) assert.ok((await f.run(shop, shelter, mode)).meters > 5500)
  // Repeating the same short leg after a cross-city walk must produce the same geometry.
  await f.run(shelter, shop, 'walk')
  assert.ok(f.files.includes(index.walk))
  assert.deepEqual(await f.run(cafe, shop, 'walk'), walk)
})
test('pins added after a route can use the loaded rail, street and walking networks', async () => {
  const pins = [[additions[0].id, additions[0].point]]
  const f = fixture(pins)
  const origin = 'way/210326664'
  await f.run(origin, pins[0][0], 'walk')
  await f.run(origin, pins[0][0], 'train')
  pins.push([additions[1].id, additions[1].point])
  for (const mode of ['walk', 'bike', 'drive', 'train']) {
    const result = await f.run(pins[0][0], pins[1][0], mode)
    assert.ok(result?.meters > 5000, mode)
  }
})
test('a coordinate too far from a street cannot invent a route', async () => {
  const f = fixture([['visit/lake', [-87.55, 41.94]]])
  for (const mode of ['walk', 'drive', 'bike', 'train'])
    assert.equal(await f.run('visit/lake', 'way/210326664', mode), undefined)
})
test('every community area has a jump point and the regional directory retains all original IDs', () => {
  assert.equal(Object.keys(areas).length, 77)
  assert.equal(new Set(ids).size, ids.length)
  assert.equal(region.main, Object.keys(streets.anchors).length)
  assert.ok(region.stations >= 140)
  assert.ok(region.buildings > 750000)
})
test('opening polygons round trip without changing a clipped vertex', () => {
  const { city } = overviewAssets()
  assert.deepEqual(unpackRoads(JSON.parse(JSON.stringify(packSurfaces(city).streets))), city.roads)
  assert.deepEqual(packSurfaces(city).surfaces.map(unpackSurfaces), [
    city.water,
    city.greens,
    city.bridges,
  ])
})
test('both airport trains reach Cloud Gate without downloading full roads or walking graph', async () => {
  for (const [station, line] of [
    ['station/40890', 'Blue'],
    ['station/40930', 'Orange'],
  ]) {
    const f = fixture()
    const ride = await f.run(station, 'way/137060274', 'train')
    assert.equal(ride.rides[0].line, line)
    assert.ok(ride.meters > 15000)
    assert.ok(f.size() < 950000 && !f.files.includes(index.walk) && !f.files.includes(index.road))
  }
})
test('local walking packs agree point by point with the complete graph', async () => {
  const full = network(new Uint8Array(gunzipSync(raw(index.walk))), false)
  for (const [from, to] of [
    ['node/153557739', 'way/24826230'],
    ['way/24826230', 'node/153557739'],
    ['way/125667497', 'way/24826230'],
  ]) {
    const f = fixture(),
      actual = await f.run(from, to, 'walk')
    const expected = full.search(full.anchors[ids.indexOf(from)], full.anchors[ids.indexOf(to)], 'walk')
    assert.ok(actual?.points.length > 1)
    assert.deepEqual(actual, expected)
    assert.ok(!f.files.includes(index.walk))
  }
})
test('long trips share the road graph and respect gaps in airport foot access', async () => {
  const f = fixture(),
    pair = ['node/6061066258', 'way/210701534']
  for (const mode of ['drive', 'bike', 'walk']) {
    const leg = await f.run(...pair, mode)
    assert.ok(leg.meters > 32000 && leg.points.length > 100)
  }
  assert.equal(f.files.filter((n) => n === index.road).length, 1)
  assert.equal(await f.run('station/40890', 'way/137060274', 'walk'), undefined)
  assert.ok((await f.run('station/40890', 'way/137060274', 'drive')).meters > 20000)
})
