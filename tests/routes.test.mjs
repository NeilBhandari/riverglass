import { test } from 'node:test'
import assert from 'node:assert/strict'
import { routeTrack, nearestOnRoute, along, advance } from '../src/routeTrack.ts'
import { detailWindow, tileKey } from '../src/detailTiles.ts'
import { createPlan, schedule, setDay } from '../src/itinerary.ts'

const profile = {
  days: 3,
  start: 'Flexible',
  travelers: 2,
  hotel: 'Split my stay',
  budget: 600,
  currency: 'USD',
  lodging: true,
  flights: false,
  interests: ['Food', 'Architecture'],
  pace: 'Balanced',
  transport: 'Walk',
  walking: 'Moderate walks',
  notes: 'None',
}
const stops = ['node/5457071877', 'way/95486962', 'way/64388609'].map((id) => ({ id, duration: 45 }))
const p = setDay(createPlan(profile), 1, stops)
const track = routeTrack(schedule(p, 1))
test('every valid walk has its own geometry and cumulative length including hotel transfers', () => {
  for (let n = 1; n <= 3; n++) {
    const day = schedule(p, n),
      route = routeTrack(day)
    assert.equal(route.length, day.paths.length)
    assert.equal(
      route.reduce((acc, line) => acc + line.meters, 0),
      day.meters,
    )
    for (const line of route) {
      assert.deepEqual(along(line, 0), line.points[0])
      assert.deepEqual(along(line, 1), line.points.at(-1))
      assert.equal(line.length, line.offsets.at(-1))
    }
  }
  assert.equal(track[0].from, 'Chicago Chop House')
  assert.equal(track[0].to, 'Aqua')
})
test('a jump bypasses unloaded detail tiles even on a long diagonal route', () => {
  const leg = track[0],
    start = along(leg, 0),
    end = along(leg, 1)
  assert.ok(leg.meters > 1500)
  assert.ok(new Set(leg.points.map(tileKey)).size > 5)
  const near = detailWindow(start, 300)
  assert.ok(!near.has(tileKey(end)))
  const next = detailWindow(end, 300)
  assert.ok(!next.has(tileKey(start)))
  const sample = along(leg, 0.546)
  const preview = detailWindow(start, 300, sample, end)
  assert.ok(preview.has(tileKey(sample)) && preview.has(tileKey(end)))
  assert.deepEqual(along(leg, 0.546), sample)
})
test('screen hit testing accounts for depth and ignores gaps or points behind the camera', () => {
  const line = {
    points: [
      [0, 0],
      [9, 0],
      [10, 0],
    ],
    offsets: [0, 9, 10],
    length: 10,
  }
  assert.deepEqual(along(line, 0.5), [5, 0])
  const hit = nearestOnRoute([line], ([x, z]) => [x * 10, z, x === 0 ? 1 : 2], 45, 0, 3)
  assert.equal(hit.index, 0)
  assert.ok(Math.abs(hit.fraction - 0.3) < 1e-9)
  assert.equal(
    nearestOnRoute([line], ([x, z]) => [x, z, -1], 7, 0, 2),
    undefined,
  )
  assert.equal(
    nearestOnRoute([line], ([x, z]) => [x, z, 1], 7, 20, 2),
    undefined,
  )
  assert.equal(nearestOnRoute([line, line], ([x, z]) => [x, z, 1], 7, 0, 2, 1).index, 1)
})
test('playback follows the next known leg but stops at a personal or missing connection', () => {
  const next = advance(track, { index: 0, fraction: 0.999 }, 15)
  assert.equal(next.index, 1)
  assert.ok(next.playing)
  const custom = setDay(p, 1, [
    ...stops.slice(0, 2),
    { custom: 'An appointment', duration: 10 },
    ...stops.slice(1),
  ])
  const split = routeTrack(schedule(custom, 1))
  assert.equal(split[1].connected, false)
  assert.deepEqual(advance(split, { index: 0, fraction: 0.999 }, 15), {
    index: 0,
    fraction: 1,
    playing: false,
  })
  assert.equal(routeTrack(schedule(setDay(p, 1, []), 1)).length, 0)
})
