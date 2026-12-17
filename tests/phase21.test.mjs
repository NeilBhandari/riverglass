import { test } from 'node:test'
import assert from 'node:assert/strict'
import { plan as sample } from '../scripts/cta-sample.mjs'
import { schedule, validPlan } from '../src/itinerary.ts'
import { blank, backup, importTrip } from '../src/trips.ts'
import { revise, readAdjustment, replacements } from '../src/replan.ts'
import { inspectDay, checkDays, reportForAI } from '../src/tripCheck.ts'
import { travelDefaults } from '../src/travelDefaults.ts'
import { visitor } from '../src/visitor.ts'
import { hoursOf } from '../src/hours.ts'
import { getItem, hotels } from '../src/discovery.ts'
import { suitableAge } from '../src/theme.ts'
import { hasAll } from '../src/venueInfo.ts'
import { validIntent } from '../shared/edits.ts'
import { reviewRequest } from '../shared/review.ts'
const ids = ['way/124873919', 'way/147399567', 'relation/17460539', 'way/150407241']
function build() {
  const stops = ids.map((id, i) => ({
    id,
    duration: 35,
    time: [540, 610, 720, 810][i],
    ...(i === 2 && { locked: true }),
  }))
  return { ...sample, days: { 1: { stops }, 3: { stops: [{ id: ids[0], duration: 85 }] } } }
}
const route = (a, b, mode, date, departure) => ({ minutes: 10, meters: 735, points: [], departure })
test('whole-trip check covers a hotel-only move and sparse open dates without allocating one row per day', () => {
  const plan = build()
  plan.profile = { ...plan.profile, days: 100000000, start: 'Flexible' }
  plan.stays = [
    { id: hotels[0].id, from: 1, until: 2 },
    { id: hotels[1].id, from: 2, until: 3 },
  ]
  assert.deepEqual(checkDays(plan), [1, 2, 3])
  const hotel = inspectDay(plan, 2, schedule(plan, 2, route))
  assert.equal(hotel.minutes, 10)
  assert.equal(hotel.missing, 0)
  const gap = inspectDay(
    plan,
    2,
    schedule(plan, 2, () => undefined),
  )
  assert.equal(gap.missing, 1)
  assert.match(gap.issues.join(' '), /Unverified/)
})
test('a delay affects only future departures, respects a locked appointment and survives private backup', () => {
  const plan = build()
  const prev = schedule(plan, 1, route)
  const result = revise(plan, 1, prev, 1, { kind: 'delay', minutes: 25 }, [], route)
  assert.ok(result.plan, result.issues.join(' '))
  const next = schedule(result.plan, 1, route)
  assert.deepEqual(
    next.stops.map((s) => s.time),
    [540, 625, 720, 810],
  )
  assert.equal(next.connections[1].departure, 600)
  assert.equal(next.connections[2].departure, 660)
  assert.equal(result.plan.days[1].stops[2], plan.days[1].stops[2])
  assert.equal(result.plan.days[3], plan.days[3])
  assert.equal(plan.days[1].stops[0].waitAfter, undefined)
  assert.equal(validPlan(result.plan), true)
  const saved = backup({ ...blank(), profile: plan.profile, title: plan.title, plan: result.plan })
  assert.equal(importTrip(saved).plan.days[1].stops[0].waitAfter, 25)
  const invalid = structuredClone(result.plan)
  invalid.days[1].stops[0].waitAfter = -300
  assert.equal(validPlan(invalid), false)
})
test('impossible connections, locked skips and unmapped travel block applying the revision', () => {
  const plan = build()
  const prev = schedule(plan, 1, route)
  const late = revise(plan, 1, prev, 1, { kind: 'delay', minutes: 180 }, [], route)
  assert.equal(late.plan, undefined)
  assert.match(late.changes.join(' '), /min late/)
  assert.equal(revise(plan, 1, prev, 2, { kind: 'skip' }, [], route).plan, undefined)
  assert.equal(
    revise(plan, 1, prev, 1, { kind: 'delay', minutes: 5 }, [], () => undefined).plan,
    undefined,
  )
  const skip = revise(plan, 1, prev, 1, { kind: 'skip' }, [], route)
  assert.deepEqual(
    skip.plan.days[1].stops.map((s) => s.id),
    [ids[0], ids[2], ids[3]],
  )
  assert.equal(skip.plan.days[1].stops[1].time, 720)
  assert.equal(
    revise(plan, 1, prev, 1, { kind: 'indoor' }, [{ index: 0, id: ids[3] }], route).plan,
    undefined,
  )
})
test('a question about a booking checks explicit times without silently moving them', () => {
  const plan = build()
  const view = schedule(plan, 1, route)
  const proposal = revise(
    plan,
    1,
    view,
    1,
    { kind: 'delay', minutes: 45, prompt: 'Can we make the dinner reservation?' },
    [],
    route,
  )
  assert.match(proposal.changes.join(' '), /scheduled for .*20 min late/)
  assert.equal(proposal.plan, undefined)
})
test('AI delay slots must quote the traveler and cannot shift a different day', () => {
  const plan = build()
  const request = 'We lost 25 minutes after stop 2'
  const intent = { action: 'replan', value: '25 minutes', target: 'stop 2', day: '', time: '', to: '' }
  assert.ok(validIntent(intent, request))
  assert.ok(!validIntent({ ...intent, value: '55 minutes' }, request))
  assert.deepEqual(readAdjustment(request, plan, 1, intent), { kind: 'delay', minutes: 25, after: 2 })
  assert.equal(readAdjustment('running late on day 3', plan, 1), undefined)
  assert.equal(readAdjustment('go running for 20 minutes', plan, 1), undefined)
  assert.equal(readAdjustment("it's raining, move outdoor plans indoors", plan, 1).kind, 'indoor')
  assert.equal(readAdjustment('walk less for the rest of the day', plan, 1).kind, 'less')
})
test('route check AI payload is aggregate only. Preferences exclude text, ages, addresses and free-form interests', () => {
  const plan = build()
  plan.days[1].stops[1] = { custom: 'Private dinner', time: 550, duration: 20 }
  const report = inspectDay(
    plan,
    1,
    schedule(plan, 1, () => undefined),
  )
  const publicData = reportForAI(
    { review: true, days: 3, stops: 4, travel: 0, buffer: 15, pace: 'Balanced', flags: ['balanced'] },
    [report],
  )
  assert.ok(reviewRequest(publicData))
  assert.ok(publicData.flags.includes('travel'))
  assert.ok(!publicData.flags.includes('balanced'))
  assert.equal(publicData.checked.flagged, 1)
  assert.ok(!reviewRequest({ ...publicData, checked: { ...publicData.checked, name: 'private' } }))
  assert.ok(!JSON.stringify(publicData).includes('Private dinner'))
  const prefs = travelDefaults({
    ...plan.profile,
    interests: ['Food', 'My private interest'],
    travel: { youngest: 12 },
    diet: 'secret',
    must: 'secret',
  })
  assert.deepEqual(prefs, {
    pace: 'Balanced',
    walking: 'Flexible',
    transport: 'Public transit',
    routeBy: 'fastest',
    interests: ['Food'],
  })
})
test('official visitor details drive closed days, admissions, menu matches and minimum age', () => {
  assert.deepEqual(hoursOf('way/163779324')[2], [])
  assert.deepEqual(hoursOf('way/23986958')[1], [[600, 960]])
  assert.equal(visitor('way/181379030').admissionUSD, 10)
  assert.equal(visitor('node/4060205627').admissionUSD, 23)
  assert.ok(hasAll(getItem('node/5441383176'), ['Vegan', 'Gluten-free']))
  assert.equal(suitableAge({ id: 'poi/node/1370035488' }, { travel: { youngest: 20 } }), false)
})
test('indoor searches keep locked outdoor activities and ignore completed visits', async () => {
  const plan = build()
  plan.days[1].stops = [
    { id: 'relation/5328430', time: 630, duration: 45 },
    { id: 'way/23888253', time: 790, duration: 50, locked: true },
  ]
  const prev = schedule(plan, 1, route)
  const signal = new AbortController().signal
  assert.deepEqual(await replacements(plan, 1, prev, 1, 'indoor', signal), [])
  const swaps = await replacements(plan, 1, prev, 0, 'indoor', signal)
  assert.equal(swaps.length, 1)
  assert.equal(swaps[0].index, 0)
  assert.notEqual(swaps[0].id, plan.days[1].stops[0].id)
})
