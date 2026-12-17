import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import city from '../src/data/citywide.json' with { type: 'json' }
import { installGuide } from '../src/guide.ts'
import { getItem } from '../src/discovery.ts'
import { validTiming } from '../shared/timing.ts'
import { parseWeek, hoursOf, fit, windows, weekday, hoursLabel } from '../src/hours.ts'
import { orderStops, slotFor } from '../src/optimize.ts'
import { forecast } from '../src/budget.ts'
import { createPlan, validPlan, schedule, setDay, costOf } from '../src/itinerary.ts'
import { blank, backup, importTrip, checkJourney } from '../src/trips.ts'
import { reviewPlan } from '../src/review.ts'
import { reviewRequest, reviewAdvice } from '../shared/review.ts'
import { makeWorker } from '../worker/index.ts'
import { sandboxOrigin } from '../shared/stay.ts'
const raw = readFileSync('public/riverglass-city/' + city.guide)
installGuide(raw)
const guide = JSON.parse(gunzipSync(raw))
const profile = {
  days: 2,
  start: '2026-12-17',
  travelers: 2,
  budget: 500,
  currency: 'USD',
  lodging: true,
  flights: false,
  hotel: 'Already arranged',
  pace: 'Balanced',
  interests: ['Architecture'],
  transport: 'Walk',
  walking: 'Moderate walks',
  notes: 'None',
}
const plan = { profile, title: 'Test', days: { 1: { stops: [] } }, stays: [] }
const visit = (id, duration = 45) => ({ id, duration })
const cafe = 'way/210326664'
test('opening rules retain weekly closures, split days and overnight carryover', () => {
  const hours = parseWeek('Fr-Mo 09:00-12:00, 14:00-18:00; Tu 22:00-02:00; Su off')
  assert.deepEqual(hours[0], [])
  assert.deepEqual(hours[3], [[0, 120]])
  assert.equal(fit(hours[1], 690, 31), 840)
  assert.equal(fit(hours[1], 690, 30), 690)
  assert.equal(fit(hours[2], 1410, 90, 1600), 1410)
  assert.equal(fit(hours[1], 1050, 60), undefined)
  assert.deepEqual(parseWeek('24/7')[1], [[0, 1440]])
  for (const rule of [
    'Mo 06:00-25:00',
    'sunrise-sunset',
    'PH off',
    'Mo 09:00-17:00; Dec off',
    'Tu 12:00+',
  ])
    assert.equal(parseWeek(rule), null)
  assert.equal(weekday('2028-02-28', 2), 2)
  assert.equal(weekday('Flexible'), undefined)
  const scheduled = Object.values(guide).filter((r) => r.length <= 6 && r[4])
  assert.equal(scheduled.filter((r) => r[0] !== 'Norridge').length, 1559)
  assert.equal(scheduled.filter((r) => r[0] === 'Norridge').length, 15)
  assert.ok(Object.keys(guide).filter((id) => hoursOf(id)).length >= 1400)
})
test('unavailable dates, unknown hours and appointments are distinct', () => {
  const stop = visit(cafe, 55)
  assert.equal(fit(windows(cafe, 4), 600, 55), 720)
  assert.equal(slotFor(stop, 580, 590, 4, 1140).time, 720)
  assert.equal(slotFor(stop, 580, 590, 2, 1140).closed, true)
  assert.equal(slotFor({ ...stop, time: 585 }, 580, 590, 4, 1140).outside, true)
  assert.equal(slotFor({ ...stop, time: 585 }, 580, 590, 4, 1140).time, 585)
  assert.match(hoursLabel(cafe, 2), /Closed/)
  assert.match(hoursLabel('missing', 2), /unknown/)
  assert.equal(slotFor({ custom: 'Appointment', duration: 60 }, 540, 600, 3, 1140).outside, false)
})
test('timing works with travel, breaks, custom days, soft finish and pinned times', () => {
  const t = { start: 600, end: 720, buffer: 20, flex: 30 }
  const p = {
    ...plan,
    profile: { ...profile, timing: t },
    days: {
      1: {
        stops: [
          { custom: 'A', duration: 50 },
          { custom: 'B', duration: 60 },
        ],
      },
      2: { timing: { ...t, flex: 0 }, stops: [{ custom: 'S', duration: 135 }] },
    },
  }
  const route = () => ({ minutes: 5, meters: 200, points: [] })
  const day = schedule(p, 1, route)
  assert.equal(day.stops[0].time, 600)
  assert.ok(day.stops[1].time >= 675)
  assert.ok(day.flexUsed && !day.late)
  assert.ok(schedule(p, 2).late)
  const locked = setDay(p, 1, [
    { custom: 'A', duration: 65 },
    { custom: 'B', time: 630, duration: 30 },
  ])
  assert.equal(schedule(locked, 1).stops[1].time, 630)
  assert.ok(schedule(locked, 1).stops[1].warnings.length)
  for (const bad of [{ start: 900 }, { end: 1440 }, { buffer: -5 }, { flex: 90 }, { private: 'abc' }])
    assert.equal(validTiming({ ...t, ...bad }), false)
  assert.ok(validPlan(p))
  assert.equal(validPlan({ ...p, days: { 1: { ...p.days[1], timing: { ...t, start: -1 } } } }), false)
  const saved = { ...blank(), title: p.title, profile: p.profile, plan: p, day: 2 }
  assert.ok(checkJourney(saved))
  assert.deepEqual(importTrip(backup(saved)).plan, p)
})
test('route improvements avoid backtracking without modifying bookings or selected modes', () => {
  const ids = ['way/124873919', 'way/150407241', 'way/147399567', 'relation/17460539']
  assert.ok(ids.every((id) => getItem(id)))
  const p = setDay(
    plan,
    1,
    ids.map((id) => visit(id, 15)),
  )
  const result = orderStops(p, 1)
  assert.ok(result?.saved > 80)
  assert.deepEqual(
    p.days[1].stops.map((s) => s.id),
    ids,
  )
  assert.equal(
    orderStops(
      setDay(
        p,
        1,
        p.days[1].stops.map((s) => ({ ...s, time: 600 })),
      ),
      1,
    ),
    undefined,
  )
  p.days[1].modes = { 'way/124873919|way/150407241|0': 'walk' }
  assert.equal(orderStops(p, 1), undefined)
})
test('allowances replace only missing prices and retain group and currency scope', () => {
  const item = Object.keys(guide).find((id) => getItem(id)?.kind === 'restaurant')
  assert.ok(item)
  const p = setDay({ ...plan, allowances: { meal: 20, visit: 15, ride: 3, night: 120 } }, 1, [
    visit(item),
    { custom: 'Museum', duration: 40, price: 12, perPerson: true },
  ])
  assert.equal(costOf(p).total, 24)
  assert.equal(forecast(p, 1).total, 24 + 40 + 12 + 120)
  assert.equal(forecast(p, 1).day, 24 + 40 + 6 + 120)
  p.days[1].stops[0].price = 0
  assert.equal(forecast(p, 1).total, 24 + 12 + 120)
  const edited = { ...p, profile: { ...profile, lodging: false, flights: true }, flights: 70 }
  assert.equal(forecast(edited, 1).total, 24 + 12 + 70)
  assert.equal(validPlan({ ...p, allowances: { ...p.allowances, ride: -1 } }), false)
  assert.equal(createPlan({ ...profile, currency: 'EUR' }, p).allowances, undefined)
  assert.equal(forecast({ ...plan, profile: { ...profile, currency: 'EUR' } }, 1).unpriced, 1)
})
test('reviews exclude private data, reject invented priorities and validate the same free-only endpoint', async () => {
  const p = setDay(plan, 1, [{ custom: 'Private appointment', duration: 90, time: 1380, price: 999 }])
  const report = reviewPlan(p, 1, schedule(p, 1))
  const data = report.data
  assert.ok(data.flags.includes('budget') && data.flags.includes('overrun'))
  assert.doesNotMatch(JSON.stringify(data), /Private|999|2026|1380|500/)
  assert.ok(reviewRequest(data))
  assert.equal(reviewRequest({ ...data, details: 'never' }), false)
  assert.equal(reviewAdvice({ focus: 'closed', advice: 'Skip it.' }, data), false)
  let calls = 0
  const handler = makeWorker(async (url, init) => {
    calls++
    assert.ok(!init.body.includes('Private'))
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({ focus: 'overrun', advice: 'Add a 45 minute break.' }),
          },
        },
      ],
    })
  })
  const ask = (body, free = 'true') =>
    handler.fetch(
      new Request(sandboxOrigin + '/api/preferences', {
        method: 'POST',
        headers: { origin: sandboxOrigin, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
      { GROQ_API_KEY: 'fake', AI_FREE_ONLY: free },
    )
  assert.equal((await ask(data, 'false')).status, 503)
  assert.equal((await ask({ ...data, other: 'x' })).status, 400)
  assert.deepEqual((await (await ask(data)).json()).review, { focus: 'overrun', advice: '' })
  assert.equal((await ask(data)).status, 429)
  assert.equal(calls, 1)
})
