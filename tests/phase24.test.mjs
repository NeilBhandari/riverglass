import { test } from 'node:test'
import assert from 'node:assert/strict'
import { plan as sample } from '../scripts/cta-sample.mjs'
import { readCoordination } from '../src/coordinate.ts'
import { detour } from '../src/detour.ts'
import { validPlan, schedule } from '../src/itinerary.ts'
import { providerIntent } from '../shared/edits.ts'
import { upcoming, currentReport } from '../src/monitor.ts'
import { matchPosition } from '../src/liveLeg.ts'
import { world } from '../src/district.ts'
import { routeTrack } from '../src/routeTrack.ts'
import { visitHours } from '../src/hours.ts'
import { hasTag } from '../src/venueInfo.ts'
import { fitMissed } from '../src/defer.ts'
const park = { id: 'way/23888253', duration: 60 }
const dinner = { id: 'node/318274065', time: 1110, duration: 75, locked: true }
const tower = { id: 'way/150407241', duration: 45, time: 900, locked: true }
const plan = {
  ...sample,
  profile: { ...sample.profile, transport: 'Walk', start: '2027-01-12', notes: 'None' },
  days: { 1: { stops: [park, dinner] }, 2: { stops: [tower] }, 3: sample.days[3] },
}
const phrase =
  "We're running 45 minutes late, my daughter is getting tired, and it's starting to rain. Find somewhere indoors nearby, keep our dinner reservation, and move anything we miss to tomorrow."
const run = (p, text, done = 0) =>
  detour(
    p,
    1,
    readCoordination(text, p, 1),
    done,
    (f) => f(),
    new AbortController().signal,
    () => {},
  )
test('compound delay, indoor break and deferral preserve both appointments in one proposal', async () => {
  const old = structuredClone(plan)
  const result = await run(plan, phrase)
  assert.ok(result.plan, result.issue)
  assert.ok(validPlan(result.plan))
  assert.deepEqual(plan, old)
  assert.deepEqual(
    result.diff.map((d) => d.to.day),
    [1, 2],
  )
  assert.deepEqual(result.plan.days[1].stops[1], dinner)
  assert.notEqual(result.plan.days[1].stops[0].id, park.id)
  assert.equal(result.preview.view.timing.start, 585)
  assert.ok(result.plan.days[2].stops.includes(park))
  assert.ok(result.plan.days[2].stops.includes(tower))
  assert.equal(result.plan.days[3], plan.days[3])
  assert.match(result.notes.join(' '), /Day 2 .*finish/)
  assert.equal((await run(plan, phrase, 1)).plan, undefined)
})
test('no partial changes if later day is impossible, protected or beyond the trip', async () => {
  const full = {
    ...plan,
    days: { ...plan.days, 2: { stops: [{ ...tower, time: 540, duration: 720 }] } },
  }
  const res = await run(full, phrase)
  assert.equal(res.plan, undefined)
  assert.match(res.issue, /day 2/)
  assert.equal((await run(plan, phrase.replace('tomorrow', 'day 9'))).plan, undefined)
  assert.ok(readCoordination(phrase.replace('move', 'do not move'), plan, 1).error)
  assert.equal(
    await fitMissed(plan, 2, [{ ...park, price: 15 }], (f) => f(), new AbortController().signal),
    undefined,
  )
  const abort = new AbortController()
  abort.abort()
  await assert.rejects(
    fitMissed(plan, 2, [park], (f) => f(), abort.signal),
    { name: 'AbortError' },
  )
})
test('specific edits remain distinct from conditional deferral and provider fields must be quoted', () => {
  const order = 'Give the things we cannot get around to a spot on day 3'
  const intent = {
    action: 'defer',
    value: '',
    day: '',
    target: 'the things we cannot get around to',
    to: 'day 3',
    time: '',
  }
  assert.equal(providerIntent({ ...intent, to: 'day 2' }, order), undefined)
  assert.equal(providerIntent({ ...intent, target: 'stop 1' }, 'stop 1 on day 3'), undefined)
  assert.equal(readCoordination(order, plan, 1, providerIntent(intent, order)).defer, 3)
  assert.equal(
    readCoordination('We are 30 minutes late. Move stop 1 to tomorrow.', plan, 1).kind,
    'coordinate',
  )
})
test('watch matches remaining trips only, limits a station notice to its own service, and excludes system messages', () => {
  const c = (line) => ({ leg: { rides: [{ line, vehicle: 'train', from: 'Damen', to: 'Lake' }] } })
  const report = {
    notices: [
      { lines: ['Blue'], stations: [], title: 'Blue only' },
      { lines: [], stations: ['Lake'], title: 'Station' },
      { system: true, lines: [], stations: [] },
    ],
  }
  const legs = upcoming({ connections: [c('Blue'), undefined, c('Red'), c('Blue')] }, 1, report)
  assert.deepEqual(
    legs.map((l) => l.slot),
    [2, 3],
  )
  assert.deepEqual(
    legs[0].services.map(([k]) => k),
    ['station:lake'],
  )
  assert.deepEqual(
    legs[1].services.map(([k]) => k),
    ['line:Blue', 'station:lake'],
  )
  assert.equal(legs[1].matches.length, 2)
})
test('status-only disruption gets a single preview and normal service stays quiet', () => {
  const view = {
    connections: [{ leg: { rides: [{ line: 'Blue', vehicle: 'train', from: 'Lake', to: 'Damen' }] } }],
  }
  const inspect = (status, notices = []) => upcoming(view, 0, { status: { Blue: status }, notices })[0]
  assert.deepEqual(inspect('No delays').matches, [])
  assert.deepEqual(inspect('Normal Service').matches, [])
  assert.equal(inspect('Service Suspended').services[0][0], 'line:Blue')
  assert.equal(inspect('Major Delays', [{ id: '1', lines: ['Blue'], stations: [] }]).matches.length, 1)
})
test('Chicago wall clock, stale, invalid, future and previous day reports', () => {
  const now = new Date('2026-12-17T16:30:00Z')
  assert.ok(currentReport({ asOf: '2026-12-17T10:20:00' }, now))
  for (const asOf of ['2026-12-16T10:30', '2026-12-17T10:14', '2026-12-17T10:33', 'missing'])
    assert.equal(currentReport({ asOf }, now), false)
})
test('off-route guidance uses walking sections only and does not retain location', () => {
  const leg = {
    points: [
      [0, 0],
      [200, 0],
      [800, 0],
    ],
    offsets: [0, 200, 800],
    length: 800,
    meters: 800,
    minutes: 15,
    sections: [
      { kind: 'walk', start: 0, end: 1 },
      { kind: 'train', start: 1, end: 2 },
    ],
  }
  const [longitude, latitude] = world([500, 100])
  const result = matchPosition(leg, { longitude, latitude, accuracy: 15 }, 600)
  assert.equal(result.rejoin.fraction, 0.25)
  assert.equal(result.rejoin.meters, 316)
  assert.ok(!JSON.stringify(result).includes('latitude'))
  assert.equal(matchPosition(leg, { longitude, latitude, accuracy: 90 }, 600).rejoin, undefined)
  assert.equal(matchPosition(leg, { longitude, latitude, accuracy: NaN }, 600).rejoin, undefined)
})
test('route previews share geometry and keep independent labels and timing', () => {
  const today = schedule(plan, 1)
  const [a] = routeTrack(today),
    [b] = routeTrack(today)
  assert.ok(a && b)
  assert.equal(a.offsets, b.offsets)
  assert.equal(a.points, b.points)
  assert.notEqual(a.sections, b.sections)
})
test('park hours, independent dining schedules and dietary tags reach the planner', () => {
  assert.deepEqual(visitHours('way/136336857', 1), [[360, 1260]])
  assert.deepEqual(visitHours('relation/5214514', 0), [[420, 1380]])
  assert.deepEqual(visitHours('node/6318312291', 2), [[420, 1200]])
  assert.deepEqual(visitHours('node/6318312291', 6), [[600, 1080]])
  assert.deepEqual(visitHours('node/5968013418', 1), [])
  assert.ok(hasTag({ id: 'node/5968013418' }, 'Vegan'))
})
