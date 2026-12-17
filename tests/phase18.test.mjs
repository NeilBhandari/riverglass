import test from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { regionalRouter } from '../src/regionalRouting.ts'
import { serviceDays } from '../src/railRouting.ts'
import { routeTrack, along } from '../src/routeTrack.ts'
import { hoursOf } from '../src/hours.ts'
import { local } from '../src/district.ts'
import city from '../src/data/citywide.json' with { type: 'json' }
import transit from '../src/data/transit.json' with { type: 'json' }
import streets from '../src/data/streets.json' with { type: 'json' }
import { cityAssets } from '../scripts/city-assets.mjs'
const ids = [...Object.keys(streets.anchors), ...city.places.map((r) => r[0])]
const read = (name) => new Uint8Array(readFileSync('public/riverglass-city/' + name))
const unpack = (name) => JSON.parse(gunzipSync(read(name)))
const art = 'relation/1870546',
  zoo = 'relation/5328430',
  pier = 'way/24800238'
const signal = new AbortController().signal
function fixture() {
  const files = []
  const route = regionalRouter(
    {
      ...city,
      ...transit,
      ids,
      pins: [
        ['ashland', [-87.667, 41.885]],
        ['park', [-87.625, 41.882]],
      ],
    },
    async (name) => {
      files.push(name)
      return read(name)
    },
  )
  return {
    route,
    files,
    run: (from, to, mode = 'bus', departure = 540, date = '2026-12-17') =>
      route([from, to, mode, date, departure], signal),
  }
}

test('the small city manifest preserves exact pins and all transit assets belong to one feed', () => {
  const pack = JSON.parse(gunzipSync(Buffer.from(cityAssets(streets), 'base64')))
  assert.deepEqual(
    pack.columns[0].map((_, i) => pack.columns.map((c) => c[i])),
    city.places,
  )
  assert.equal(transit.feed, city.feed)
  const bus = unpack(pack.routing.bus)
  assert.equal(bus.lines.length, 124)
  assert.equal(bus.stops.length, 10678)
  assert.deepEqual(
    bus.lines.map((l) => l[2]),
    transit.routes,
  )
  assert.ok(!JSON.stringify(pack).includes('bus-0-'))
  let trips = 0
  for (const name of [transit.entries, transit.bus, ...transit.routes]) {
    const bytes = read(name)
    assert.ok(name.endsWith(createHash('sha256').update(bytes).digest('hex').slice(0, 16) + '.bin'))
    if (!name.startsWith('bus-')) continue
    assert.ok(bytes.length < 230000)
    const { paths, patterns } = unpack(name)
    for (const [, shape, stopIds, vertices, runs] of patterns) {
      assert.equal(vertices.length, stopIds.length)
      assert.ok(vertices.every((p, i) => 2 * p <= paths[shape].length && (!i || p >= vertices[i - 1])))
      for (const [, offsets, departures] of runs) {
        assert.equal(offsets.length, stopIds.length)
        trips += departures.length
      }
    }
  }
  assert.equal(trips, 91296)
  const days = serviceDays(bus.dates, '2026-12-20')
  assert.deepEqual([...days.calendar[1]], bus.dates['2026-12-19'])
  assert.deepEqual([...days.calendar[0]], bus.dates['2026-12-20'])
  assert.match(serviceDays(bus.dates, '').service, /Sample Wednesday/)
})

test('direct bus checks streets, catches the next departure, reuses tiles and jumps to the actual stop', async () => {
  const { run, route, files } = fixture()
  await assert.rejects(route([art, zoo, 'bus'], AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(files.length, 0)
  const trip = await run(art, zoo)
  assert.equal(trip.rides.length, 1)
  assert.match(trip.rides[0].line, /#151/)
  assert.ok(trip.minutes > trip.walkMinutes)
  assert.equal(trip.steps, true)
  assert.ok(!files.some((f) => [city.walk, city.road, city.rail, transit.entries].includes(f)))
  assert.ok(files.filter((f) => f.startsWith('bus-')).length <= 2)
  const calls = files.length
  const later = await run(art, zoo, 'bus', 580, '2028-01-13')
  assert.notEqual(later.rides[0].board, trip.rides[0].board)
  assert.match(later.service, /Sample Thursday/)
  assert.equal(files.length, calls)
  const [leg] = routeTrack({ stops: [{ stop: { id: art } }, { stop: { id: zoo }, leg: trip }] })
  assert.equal(leg.waypoints.length, 2)
  for (const [i, w] of leg.waypoints.entries()) {
    const expected = local(trip.points[trip.waypoints[i].index])
    const actual = along(leg, w.fraction)
    assert.ok(Math.hypot(expected[0] - actual[0], expected[1] - actual[1]) < 0.0001)
  }
  assert.equal(await run(art, zoo, 'bus', 1440), undefined)
})

test('one change uses a real intersection, includes both walks and stays within four line files', async () => {
  const { run, files } = fixture()
  const trip = await run(zoo, pier)
  assert.equal(trip.rides.length, 2)
  assert.match(trip.rides[1].to, /Navy Pier Terminal/)
  assert.ok(trip.rides[1].transferMinutes >= 2)
  assert.equal(trip.waypoints.length, 4)
  assert.ok(trip.waypoints.every((w, i, a) => i === 0 || w.index > a[i - 1].index))
  assert.ok(files.filter((f) => f.startsWith('bus-')).length <= 4)
  assert.ok(!files.includes(city.walk))
})

test('station eligibility, contradictory stair descriptions, CTA entrances and OSM candidates stay distinct', async () => {
  const entries = unpack(transit.entries),
    rail = unpack(city.rail)
  assert.equal(entries.length, rail.stations.length)
  assert.equal(entries.filter(Boolean).length, 108)
  assert.equal(entries.filter((r) => r?.length).length, 99)
  assert.deepEqual(entries[rail.stations.findIndex(([n]) => n === 'Clark/Division')], [])
  const { run, files } = fixture()
  const trip = await run('ashland', 'park', 'access')
  assert.match(trip.rides[0].entry, /CTA entrance #60020/)
  assert.match(trip.rides.at(-1).exit, /OpenStreetMap/)
  const [x, y] = entries.flat().find((r) => r?.[3] === 60020)
  assert.deepEqual(trip.points[trip.waypoints[0].index], [x, y])
  assert.ok(!files.includes(transit.bus) && !files.includes(city.walk))
  const airport = await run('park', 'way/163500121', 'access')
  assert.equal(airport.rides.at(-1).to, "O'Hare")
  assert.ok(airport.waypoints.length >= 2)
})

test('museum schedules retain evening and weekend differences', () => {
  assert.deepEqual(hoursOf('way/24800223')[2], [[600, 1260]])
  assert.deepEqual(hoursOf('way/23987046')[0], [[720, 1020]])
  assert.deepEqual(hoursOf('way/202372249')[1], [])
})
