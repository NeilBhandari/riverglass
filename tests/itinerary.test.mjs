import { test } from 'node:test'
import assert from 'node:assert/strict'
import { after } from '../shared/stay.ts'
import { validTrip } from '../shared/profile.ts'
import { interpret, endDate } from '../src/preferences.ts'
import { hotels, getItem, distance } from '../src/discovery.ts'
import {
  createPlan,
  validPlan,
  nameOf,
  schedule,
  moveStop,
  costOf,
  stayOn,
  putStay,
  gaps,
  setDay,
} from '../src/itinerary.ts'
import { walkingLeg, routedIds } from '../src/pedestrian.ts'
import data from '../src/data/pedestrian.json' with { type: 'json' }
import { city } from '../src/district.ts'

const profile = {
  days: 5,
  start: '2028-02-28',
  travelers: 2,
  hotel: 'Split my stay',
  budget: 600,
  currency: 'USD',
  lodging: true,
  flights: false,
  interests: ['Architecture', 'Food'],
  pace: 'Balanced',
  transport: 'Walk',
  walking: 'Moderate walks',
  notes: 'None',
}
test('day lengths, weeks and inclusive dates are independent of the group limit', () => {
  const read = (text) => interpret(text, 'intro', {}, '2026-12-16').change
  assert.equal(read('seventy-five days').days, 75)
  assert.equal(read('15 weeks').days, 105)
  assert.equal(read('99 nights').days, 100)
  assert.equal(read('March 1 to June 3, 2027').days, 95)
  assert.equal(read('two days for three adults').travelers, 3)
  assert.equal(interpret('2 nights at another hotel', 'hotel', profile).change.days, undefined)
  assert.equal(validTrip({ days: 90, travelers: 31 }), false)
  assert.equal(validTrip({ days: 1.5 }), false)
  assert.equal(validTrip({ days: Number.MAX_SAFE_INTEGER + 1 }), false)
  assert.equal(validTrip({ days: 3650, start: '2028-01-01' }), true)
  assert.equal(validTrip({ days: 1e12, start: '2028-01-01' }), false)
  assert.equal(after('2028-02-28', 1), '2028-02-29')
  assert.equal(endDate(profile), '2028-03-03')
})
test('there is no allocation proportional to an arbitrarily long trip', () => {
  const p = createPlan({ ...profile, days: 1000000000, start: 'Flexible' })
  assert.ok(validPlan(p))
  assert.ok(Object.keys(p.days).length < routedIds.length)
  assert.deepEqual(schedule(p, 1000000000).stops, [])
  assert.equal(p.stays.at(-1).until, 1000000000)
  const single = createPlan({ ...profile, days: 1 })
  assert.deepEqual(single.stays, [])
  assert.ok(!schedule(single, 1).end)
  const outside = createPlan({ ...profile, hotel: 'Wicker Park apartment' })
  assert.equal(outside.stays[0].custom, 'Wicker Park apartment')
  assert.equal(schedule(outside, 2).stops[0].leg, undefined)
})
test('hotel switches are checkout-exclusive and route from the previous hotel', () => {
  const trip = createPlan(profile)
  assert.equal(trip.stays.length, 2)
  assert.deepEqual(
    trip.stays.map((s) => [s.from, s.until]),
    [
      [1, 3],
      [3, 5],
    ],
  )
  const day = schedule(trip, 3)
  assert.equal(day.start.id, trip.stays[0].id)
  assert.equal(day.end.id, trip.stays[1].id)
  assert.equal(day.paths.length, day.stops.length + 1)
  assert.deepEqual(day.stops[0].leg, walkingLeg(day.start.id, day.stops[0].stop.id))
  assert.deepEqual(day.back, walkingLeg(day.stops.at(-1).stop.id, day.end.id))
  assert.equal(schedule(trip, 5).end, undefined)
  const { hotel } = interpret('eight days at three different hotels', 'intro').change
  const longer = createPlan({ ...profile, days: 8, hotel })
  assert.equal(new Set(longer.stays.map((s) => s.id)).size, 3)
  assert.equal(stayOn(longer, 7).until, 8)
  assert.equal(stayOn(longer, 8), undefined)
})
test('replacing middle nights neither removes other nights nor charges twice', () => {
  const [a, b, c] = hotels.map((h) => h.id)
  const first = putStay([], { from: 1, until: 8, rate: 80, id: a }, 8)
  const second = putStay(first, { from: 2, until: 5, rate: 100, id: b }, 8)
  const third = putStay(second, { from: 5, until: 7, rate: 90, id: c }, 8)
  assert.deepEqual(
    third.map((s) => s.id),
    [a, b, c, a],
  )
  assert.deepEqual(gaps(third, 8), [])
  assert.deepEqual(gaps(third.slice(1, 3), 8), [
    { from: 1, until: 2 },
    { from: 7, until: 8 },
  ])
  assert.equal(first[0].until, 8)
  const plan = createPlan({ ...profile, days: 8 }, undefined, third)
  assert.equal(costOf(plan).lodging, 640)
  assert.equal(costOf(plan).remaining, -40)
  for (const pair of [
    [1, 1],
    [2, 1],
    [2, 9],
    [1.5, 3],
  ])
    assert.throws(() => putStay(third, { from: pair[0], until: pair[1], id: a }, 8))
  assert.throws(() => putStay(third, { from: 1, until: 2, id: 'fake' }, 8))
  const restored = putStay(second, { from: 2, until: 5, rate: 80, id: a }, 8)
  assert.deepEqual(restored, first)
})
test('generated plans use distinct real stops, interests, pace, musts and exclusions', () => {
  const jazz = createPlan({ ...profile, interests: ['Live music'], pace: 'Relaxed' })
  assert.equal(jazz.days[1].stops.length, 3)
  assert.ok(jazz.days[1].stops.map(nameOf).includes('House of Blues'))
  const full = createPlan({
    ...profile,
    pace: 'Packed',
    must: 'Tribune Tower',
    avoid: 'Chicago Theatre',
  })
  assert.equal(full.days[1].stops.length, 6)
  assert.ok(full.days[1].stops.map(nameOf).includes('Tribune Tower'))
  const names = Object.values(full.days).flatMap((d) => d.stops.map(nameOf))
  assert.ok(!names.includes('Chicago Theatre'))
  assert.equal(new Set(names).size, names.length)
  assert.ok(validPlan(full))
})
test('preserve edited days, reflow times, flag conflicts and never bridge custom stops', () => {
  const p = createPlan(profile)
  const next = moveStop(p, 1, 1, 3, 0)
  assert.equal(next.days[3].stops[0], p.days[1].stops[1])
  assert.equal(next.days[1].stops.length, 3)
  const custom = { custom: 'Meet a friend', duration: 45, time: 560 }
  const edited = setDay(next, 1, [
    next.days[1].stops[0],
    custom,
    { ...next.days[1].stops[2], time: 1430 },
  ])
  const revised = createPlan({ ...profile, days: 40 }, edited)
  assert.deepEqual(revised.days[1], edited.days[1])
  assert.deepEqual(revised.days[3], edited.days[3])
  const day = schedule(revised, 1)
  assert.equal(day.missing, 2)
  assert.equal(day.paths.length, 1)
  assert.match(day.stops[1].warnings[0], /previous/)
  assert.match(day.stops[2].warnings[0], /midnight/)
  assert.equal(day.conflict, true)
  const short = createPlan({ ...profile, days: 1 }, revised)
  assert.deepEqual(Object.keys(short.days), ['1'])
  assert.equal(short.stays.length, 0)
})
test('per-person cost, group cost, excluded items, clear currency switch and missing rates', () => {
  const days = {
    1: {
      edited: true,
      stops: [
        { custom: 'Picnic', price: 12.51, perPerson: true, duration: 90 },
        { custom: 'Taxi', price: 8, duration: 30 },
      ],
    },
  }
  const p = {
    title: 'River escape',
    profile: { ...profile, flights: true },
    flights: 100,
    days,
    stays: [
      { from: 1, until: 3, custom: 'With family', rate: 0 },
      { from: 3, until: 5, id: hotels[0].id, rate: 125 },
    ],
    staysEdited: true,
  }
  const cost = costOf(p)
  assert.deepEqual(cost, {
    activities: 33.02,
    lodging: 250,
    total: 383.02,
    remaining: 216.98,
    missing: 0,
  })
  assert.equal(costOf({ ...p, profile: { ...profile, lodging: false } }).total, 33.02)
  const changed = createPlan({ ...profile, currency: 'EUR' }, p)
  assert.equal(costOf(changed).total, 0)
  assert.equal(changed.stays.length, 2)
  assert.equal(changed.flights, undefined)
  assert.equal(changed.days[1].stops[0].price, undefined)
  assert.equal(costOf({ ...p, stays: [] }).missing, 4)
})
test('local storage rejects invalid references, overlapping stays and malformed prices', () => {
  const p = createPlan(profile)
  assert.ok(validPlan(JSON.parse(JSON.stringify(p))))
  for (const change of [
    { stays: [p.stays[0], p.stays[0]] },
    { title: '' },
    { days: { 6: p.days[1] } },
    { days: { 1: { stops: [{ id: 'way/999999999', duration: 30 }] } } },
    { flights: -20 },
    { days: { 1: { stops: [{ custom: 'hello', duration: 0 }] } } },
    { days: [] },
    { profile: {} },
  ]) {
    assert.ok(!validPlan({ ...p, ...change }))
  }
})
test('Valhalla rows match the extract and decode to real local geometry', () => {
  assert.equal(data.sha256, city.coreSha256)
  assert.equal(data.ids.length, data.rows.length)
  assert.ok(routedIds.length > data.ids.length)
  assert.ok(hotels.every((x) => routedIds.includes(x.id)))
  let total = 0
  for (const id of data.ids) {
    const start = getItem(id)
    assert.ok(start)
    for (const end of data.ids) {
      if (end === id) continue
      const route = walkingLeg(id, end)
      if (!route) continue
      total++
      assert.ok(route.minutes >= 0 && route.meters >= 0 && route.points.length >= 2)
      assert.ok(distance(start.point, route.points[0]) < 130)
      assert.ok(distance(getItem(end).point, route.points.at(-1)) < 130)
    }
  }
  assert.equal(total, data.count)
  assert.equal(walkingLeg('unknown', hotels[0].id), undefined)
})
