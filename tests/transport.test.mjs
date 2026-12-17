import { test } from 'node:test'
import assert from 'node:assert/strict'
import { walkAssets } from '../scripts/walk-assets.mjs'
import { walkEngine } from '../src/walkEngine.ts'
import { gunzipSync } from 'node:zlib'
import { roadRouter, expandRoads } from '../src/roadRouting.ts'
import { chooseMode, createPlan, setDay, validPlan, schedule } from '../src/itinerary.ts'
import { along, routeTrack } from '../src/routeTrack.ts'
import { local, city } from '../src/district.ts'
import raw from '../src/data/roads.json' with { type: 'json' }
import rail from '../src/data/rail.json' with { type: 'json' }

const { index, files } = walkAssets(false, true)
const park = 'relation/20437366',
  gold = 'node/153361299',
  willis = 'way/380868216',
  library = 'way/28292694'
const signal = new AbortController().signal
const router = walkEngine(index, async (file) => files.get(file))
const journey = (mode, date = '2026-12-16', time = 580) =>
  router.route([park, gold, mode, date, time], signal)

test('transport loads on demand with independent, reusable, bounded assets', async () => {
  const reads = []
  const engine = walkEngine(index, async (f) => {
    reads.push(f)
    return files.get(f)
  })
  assert.deepEqual(reads, [])
  const drive = await engine.route([park, gold, 'drive'], signal)
  const bike = await engine.route([park, gold, 'bike'], signal)
  assert.deepEqual(reads, [index.modes.roads])
  assert.ok(files.get(index.modes.roads).length < 400000)
  assert.deepEqual(expandRoads(JSON.parse(gunzipSync(files.get(index.modes.roads)))), raw)
  assert.ok(files.get(index.modes.rail).length < 128 * 1024)
  assert.equal(drive.mode, 'drive')
  assert.equal(bike.mode, 'bike')
  assert.ok(bike.meters > 3500 && drive.meters > 3500 && bike.minutes > 5 && drive.minutes > 8)
  assert.notDeepEqual(bike.points, drive.points)
  assert.notDeepEqual(drive.points, (await engine.route([gold, park, 'drive'], signal)).points.reverse())
  assert.ok(raw.anchors.every((ids) => ids.length === Object.keys(index.anchors).length))
  assert.equal(rail.stations.length, 46)
  assert.equal(rail.sha256, city.sha256)
})
test('the vehicle search honors directed access, prohibited turns and bicycle-only links', () => {
  const route = roadRouter({
    points: [0, 0, 1000, 0, 2000, 0, 1000, 1000, 0, 500],
    lights: [],
    anchors: [
      [0, 2],
      [0, 2],
    ],
    links: [
      [0, 1, 20, 15, 10, 1],
      [0, 4, 0, 15, 10, 4],
      [1, 2, 20, 0, 10, 2],
      [1, 3, 20, 0, 10, 3],
      [3, 2, 20, 0, 10, 3],
      [4, 2, 0, 15, 10, 5],
    ],
    rules: [[1, 1, 2, 1, 0, 0]],
  })
  assert.deepEqual(route(0, 1, 'drive').points, [
    [0, 0],
    [0.0001, 0],
    [0.0001, 0.0001],
    [0.0002, 0],
  ])
  assert.deepEqual(route(0, 1, 'bike').points, [
    [0, 0],
    [0, 0.00005],
    [0.0002, 0],
  ])
  assert.equal(route(1, 0, 'drive'), undefined)
})
test('a train itinerary uses the timetable, actual access walks, and a mapped transfer', async () => {
  const trip = await journey('train')
  assert.equal(trip.mode, 'train')
  assert.ok(trip.walkMinutes > 0 && trip.walkMinutes < trip.minutes)
  assert.equal(trip.rides.length, 2)
  assert.ok(trip.rides.every((r) => r.stops >= 1 && /AM|PM/.test(r.alight)))
  assert.ok(trip.rides[1].transferMinutes >= 3)
  assert.ok(trip.rides[1].approach.includes('walk'))
  assert.match(trip.service, /Scheduled/)
  assert.notEqual((await journey('train', '2026-12-16', 625)).minutes, trip.minutes)
  const direct = await router.route([library, gold, 'train', '2026-12-16', 580], signal)
  assert.equal(direct.rides.length, 1)
  assert.equal(direct.rides[0].line, 'Red')
  for (const [a, b] of trip.points)
    assert.ok(
      a >= city.groundBounds[0] &&
        a <= city.groundBounds[2] &&
        b >= city.groundBounds[1] &&
        b <= city.groundBounds[3],
    )
  assert.match((await journey('train', '')).service, /Sample Wednesday/)
  assert.match((await journey('train', '2027-01-03')).service, /Scheduled/)
  assert.match((await journey('train', '2027-03-07')).service, /Sample Sunday/)
  assert.equal(await journey('train', '2026-12-16', 1500), undefined)
  const inaccessible = Object.keys(index.anchors).find((_, i) => !rail.access[0][i].length)
  assert.equal(await router.route([inaccessible, gold, 'train'], signal), undefined)
})
test('mode choices follow the correct ordered pair, include hotel legs and preserve fixed times and unaffected days', async () => {
  const p = setDay(
    createPlan({
      days: 3,
      start: '2026-12-16',
      travelers: 2,
      hotel: 'Flexible',
      budget: 600,
      currency: 'USD',
      lodging: true,
      flights: false,
      interests: ['Architecture'],
      pace: 'Balanced',
      transport: 'Flexible',
      walking: 'Moderate walks',
      notes: 'None',
    }),
    1,
    [
      { id: park, duration: 40 },
      { id: gold, duration: 30, time: 610 },
      { id: willis, duration: 30 },
    ],
  )
  const original = schedule(p, 1)
  assert.ok(original.stops[1].warnings.length)
  const key = original.connections[1].key
  const plan = chooseMode(p, 1, key, 'drive')
  assert.ok(validPlan(JSON.parse(JSON.stringify(plan))))
  assert.equal(plan.days[2], p.days[2])
  assert.equal(plan.stays, p.stays)
  const drive = await journey('drive')
  const lookup = (a, b, m) => (m === 'drive' ? drive : undefined)
  const changed = schedule(plan, 1, lookup)
  assert.equal(changed.stops[1].time, 610)
  assert.equal(changed.stops[1].warnings.length, 0)
  assert.equal(changed.connections[2].mode, 'walk')
  assert.equal(changed.connections.at(-1).to, plan.stays[0].id)
  const track = routeTrack(changed)
  assert.equal(track[0].mode, 'drive')
  const end = local(drive.points.at(-1))
  assert.ok(Math.hypot(...along(track[0], 1).map((v, i) => v - end[i])) < 0.01)
  const reversed = setDay(plan, 1, [...plan.days[1].stops].reverse())
  assert.equal(schedule(reversed, 1).mixed, false)
  assert.ok(!validPlan(chooseMode(plan, 1, key, 'plane')))
})
test('a missing file cannot fabricate travel times or break existing walks', async () => {
  let fail = true
  const engine = walkEngine(index, async (name) => {
    if (fail && name === index.modes.roads) throw Error('Unavailable')
    return files.get(name)
  })
  await assert.rejects(engine.route([park, gold, 'bike'], signal), /Unavailable/)
  assert.ok((await engine.route([park, gold], signal)).points.length > 0)
  fail = false
  assert.ok((await engine.route([park, gold, 'bike'], signal)).minutes > 0)
  await assert.rejects(engine.route([park, gold, 'train'], AbortSignal.abort()), {
    name: 'AbortError',
  })
})

test('new districts connect to the existing map and across town without building downloads', async () => {
  const north = 'relation/5328430',
    pier = 'way/24800238',
    west = 'way/205221993',
    east = 'way/24825591'
  const wicker = 'node/353790529',
    chinatown = 'node/153480529'
  for (const [u, v] of [
    [north, pier],
    [west, east],
    [wicker, chinatown],
    ['way/202372249', 'relation/17430414'],
  ]) {
    for (const mode of ['drive', 'bike', 'walk']) {
      const leg = await router.route([u, v, mode], signal)
      assert.ok(leg.meters > 3000 && leg.minutes > 5 && leg.points.length > 20)
    }
  }
  const leg = await router.route([wicker, chinatown, 'train', '2026-12-16', 580], signal)
  assert.deepEqual(
    leg.rides.map((r) => r.line),
    ['Blue', 'Red'],
  )
  assert.equal(leg.rides[0].from, 'Damen')
  assert.equal(leg.rides[1].to, 'Cermak-Chinatown')
  assert.ok(leg.minutes > 20 && leg.minutes < 80)
  assert.ok(leg.walkMinutes > 0)
  assert.equal(await router.route([north, pier, 'train', '2026-12-16', 580], signal), undefined)
})
