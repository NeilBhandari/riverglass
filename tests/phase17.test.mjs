import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { gunzipSync, gzipSync } from 'node:zlib'
import { parseForecast, forecastRange, conditions } from '../src/forecast.ts'
import city from '../src/data/citywide.json' with { type: 'json' }
import rail from '../src/data/rail.json' with { type: 'json' }
globalThis.__CITY_PACK__ = gzipSync(JSON.stringify(city)).toString('base64')
const { installGuide, typeOf } = await import('../src/guide.ts')
installGuide(readFileSync('public/riverglass-city/' + city.guide))
const { routedIds } = await import('../src/pedestrian.ts')
const ids = new Set(routedIds)
routedIds.push(...city.places.map((r) => r[0]).filter((id) => !ids.has(id)))
const { getItem } = await import('../src/discovery.ts')
const { interpret } = await import('../src/preferences.ts')
const { combinePreferences } = await import('../src/conversation.ts')
const { betterTime, findIdeas, meals, inside, previewDay } = await import('../src/dayIdeas.ts')
const { hasTag } = await import('../src/venueInfo.ts')
const { createPlan, validPlan, schedule, wishMatchers } = await import('../src/itinerary.ts')
const { requestsFor } = await import('../src/traveler.ts')
const now = Date.parse('2027-01-12T13:00Z')
const periods = Array.from({ length: 13 }, (_, i) => ({
  startTime: '2027-01-12T' + String(i + 8).padStart(2, '0') + ':00:00-06:00',
  temperatureUnit: 'F',
  temperature: 45,
  shortForecast: i === 2 ? 'Rain' : 'Fair',
  probabilityOfPrecipitation: { value: i === 2 ? 80 : 0 },
}))
const packet = (rows) => ({ properties: { periods: rows, updateTime: new Date(now).toISOString() } })
const hours = parseForecast(packet(periods), now).hours
const profile = {
  days: 2,
  start: '2027-01-12',
  travelers: 3,
  budget: 'Flexible',
  hotel: 'Already arranged',
  interests: ['Art & museums'],
  walking: 'Flexible',
  transport: 'Walk',
  pace: 'Balanced',
  notes: 'None',
  timing: { start: 540, end: 1200, buffer: 15, flex: 15 },
}
const park = 'way/23888253',
  library = 'way/28292694'
const plan = {
  profile,
  title: 'Day by the park',
  stays: [],
  days: {
    1: {
      stops: [
        { id: park, time: 600, duration: 60, price: 14 },
        { id: library, time: 930, duration: 45, locked: true },
      ],
    },
    2: { stops: [{ id: 'way/224231352', duration: 45 }] },
  },
}
const today = schedule(plan, 1, () => ({ minutes: 18, meters: 1400, points: [] }))
const signal = new AbortController().signal

test('Chicago date bounds and freshness prevent weather claims for unforecast days', () => {
  assert.equal(forecastRange('2027-01-12', Date.parse('2027-01-13T03:00Z')), true)
  assert.equal(forecastRange('2027-01-20', now), false)
  assert.equal(forecastRange('', now), false)
  assert.throws(() => parseForecast(packet(periods), now + 13 * 3600000))
  assert.throws(() => parseForecast(packet([null, {}, { startTime: 'invalid' }]), now))
  const readings = parseForecast(
    packet([
      {
        ...periods[1],
        temperature: 0,
        temperatureUnit: 'C',
        probabilityOfPrecipitation: { value: null },
      },
      { ...periods[2], temperature: 20 },
      { ...periods[3], temperature: 98 },
      { ...periods[4], shortForecast: 'Thunderstorms' },
    ]),
    now,
  ).hours
  assert.equal(readings[0].temp, 32)
  assert.equal(readings[0].rain, undefined)
  assert.deepEqual(
    readings.map((x) => x.risk),
    [false, true, true, true],
  )
})
test('avoid a rainy hour across the full visit without moving bookings or proposing an elapsed window', () => {
  assert.ok(validPlan(plan))
  assert.equal(conditions(hours, 590, 20).hour.risk, true)
  assert.equal(conditions(hours, 540, 60).clear, true)
  assert.equal(
    conditions(
      hours.filter((h) => h.start !== 600),
      590,
      20,
    ).clear,
    false,
  )
  assert.equal(betterTime(plan, 1, today, 0, hours), 540)
  assert.equal(betterTime(plan, 1, today, 0, hours, 570), 660)
  assert.equal(
    betterTime(
      plan,
      1,
      today,
      1,
      hours.map((h) => ({ ...h, risk: true })),
    ),
    undefined,
  )
  assert.equal(betterTime(plan, 1, { ...today, missing: 1 }, 0, hours), undefined)
  const moved = previewDay(plan, 1, { index: 0, time: 660, id: park, duration: 60, move: true })
  assert.equal(moved.days[1].stops[0].price, 14)
  assert.equal(moved.days[1].stops[1], plan.days[1].stops[1])
  assert.equal(moved.days[2], plan.days[2])
  assert.equal(plan.days[1].stops[0].time, 600)
})
test('nearby indoor swaps respect locks, known hours and prior visits and clear old prices', async () => {
  const slot = { index: 0, time: 600, duration: 60 }
  const ideas = await findIdeas(plan, 1, today, [slot], signal)
  assert.ok(ideas.length && ideas.length <= 3)
  assert.ok(ideas.every((i) => inside(getItem(i.id)) && i.id !== library))
  const changed = previewDay(plan, 1, ideas[0])
  assert.ok(validPlan(changed))
  assert.equal(changed.days[1].stops[0].price, undefined)
  assert.equal(changed.days[2], plan.days[2])
  assert.equal(previewDay(plan, 1, { ...ideas[0], index: 1 }), undefined)
  assert.deepEqual(await findIdeas(plan, 1, today, [slot], AbortSignal.abort()), [])
})
test('meals fit between fixed visits, respect explicit dietary tags and keep other days intact', async () => {
  const { slots } = meals(today).gaps.find((g) => g.name === 'Lunch')
  const vegan = { ...plan, profile: { ...profile, diet: 'Vegan' } }
  const ideas = await findIdeas(vegan, 1, today, slots, signal)
  assert.ok(ideas.length)
  for (const row of ideas) {
    assert.ok(hasTag(getItem(row.id), 'Vegan'))
    assert.ok(row.index === 1 && row.time >= 675 && row.time + row.duration <= 900)
    assert.ok(!['coffee', 'bakery'].includes(typeOf(getItem(row.id))))
  }
  const next = previewDay(vegan, 1, ideas[0])
  assert.equal(next.days[1].stops[2], plan.days[1].stops[1])
  assert.ok(validPlan(next))
  assert.ok(
    !meals(schedule(next, 1, () => ({ minutes: 10, meters: 600, points: [] }))).gaps.some(
      (g) => g.name === 'Lunch',
    ),
  )
})
test('a long meal request keeps the traveler and time even when a provider returns only broad search terms', () => {
  const text =
    'Plan a 3 day Chicago trip for a family of four. My daughter loves murals on day one, my son wants boxing on day two, and my wife wants rooftop dining the last evening.'
  const changes = combinePreferences(interpret(text, 'intro').change, {
    days: 3,
    wishes: [
      { theme: 'murals', when: 1 },
      { theme: 'boxing', when: 2 },
      { theme: 'rooftop dining', when: 3, searches: ['skyline views', 'restaurant', 'rooftop'] },
    ],
  })
  assert.deepEqual(
    changes.wishes.map((w) => w.who),
    ['daughter', 'son', 'wife'],
  )
  const result = createPlan({ ...profile, ...changes })
  assert.ok(validPlan(result))
  const requests = requestsFor(result)
  assert.deepEqual(
    requests.map((r) => r.visit?.day),
    [1, 2, 3],
  )
  const meal = requests[2].visit.item
  assert.match(meal.name, /rooftop/i)
  assert.ok(result.days[3].stops.find((s) => s.id === meal.id).time >= 1080)
  assert.equal(wishMatchers(result.profile)[2](getItem('node/6412859404')), 0)
})
test('regional and central train timetables use one feed with aligned, contiguous dates', () => {
  const regional = JSON.parse(gunzipSync(readFileSync('public/riverglass-city/' + city.rail)))
  assert.equal(regional.feed, city.feed)
  assert.equal(rail.feed, city.feed)
  assert.equal(regional.stations.length, 143)
  assert.deepEqual(regional.dates, rail.dates)
  const days = Object.keys(rail.dates)
  assert.ok(days.includes('2027-02-28'))
  assert.equal(days.length, (Date.parse(days.at(-1)) - Date.parse(days[0])) / 86400000 + 1)
  // Some services (e.g. a Purple Line shuttle) never enter the central graph.
  const all = new Set(regional.departures.map(([id]) => id))
  const central = new Set(rail.departures.map(([id]) => id))
  for (const ids of Object.values(regional.dates)) {
    assert.ok(ids.every((id) => all.has(id)))
    assert.ok(ids.some((id) => central.has(id)))
  }
})
