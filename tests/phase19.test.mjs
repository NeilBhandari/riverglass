import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import city from '../src/data/citywide.json' with { type: 'json' }
import transit from '../src/data/transit.json' with { type: 'json' }
import streets from '../src/data/streets.json' with { type: 'json' }
import { regionalRouter } from '../src/regionalRouting.ts'
import { fareDays, fareQuote, taps } from '../src/ctaFare.ts'
import { rankJourneys } from '../src/ctaRouting.ts'
import { routingEdit, previewRouting, setRouting } from '../src/routePreferences.ts'
import { interpret } from '../src/preferences.ts'
import { validTrip } from '../shared/profile.ts'
import { makeWorker } from '../worker/index.ts'
import { sandboxOrigin } from '../shared/stay.ts'
import { decode } from '../worker/ai.ts'
import { forecast } from '../src/budget.ts'
import { windows } from '../src/hours.ts'
import { along, routeTrack } from '../src/routeTrack.ts'
import { local } from '../src/district.ts'

const mall = 'way/1566949140',
  airport = 'station/40890',
  park = 'node/353790529',
  town = 'node/153480529'
const date = '2027-01-14'
function fixture() {
  const files = []
  let size = 0
  const route = regionalRouter(
    {
      ...city,
      ...transit,
      ids: [...Object.keys(streets.anchors), ...city.places.map((p) => p[0])],
      pins: city.nearby.map(([id, , , x, y, p]) => [id, p ?? [x, y]]),
    },
    async (file) => {
      const bytes = new Uint8Array(readFileSync('public/riverglass-city/' + file))
      files.push(file)
      size += bytes.length
      return bytes
    },
  )
  const run = (
    a,
    b,
    mode = 'fastest',
    limit,
    access = false,
    start = 660,
    signal = new AbortController().signal,
  ) => route([a, b, mode, date, start, limit, access], signal)
  return { files, run, size: () => size }
}
test('Norridge to O’Hare combines #90 and Blue, checks the transfer walk and keeps a jump at the station', async () => {
  const { run, files, size } = fixture()
  await assert.rejects(run(mall, airport, 'fastest', undefined, false, 660, AbortSignal.abort()), {
    name: 'AbortError',
  })
  assert.equal(files.length, 0)
  const journey = await run(mall, airport)
  assert.equal(journey.minutes, 38)
  assert.equal(journey.walkMinutes, 10)
  const [bus, train] = journey.rides
  assert.match(bus.line, /#90 Harlem/)
  assert.equal(train.line, 'Blue')
  assert.equal(train.boardAt - bus.alightAt, 5 * 60)
  assert.match(train.approach, /2 min transfer walk/)
  assert.equal(fareQuote(taps(journey.rides)).regular, 225)
  assert.ok(size() < 1200000)
  assert.ok(!files.some((f) => [city.road, city.walk, transit.entries].includes(f)))
  const count = files.length
  for (const priority of ['fewest', 'least', 'cheapest']) {
    assert.equal((await run(mall, airport, priority)).mode, priority)
    assert.equal(files.length, count)
  }
  const [track] = routeTrack({
    stops: [{ stop: { custom: 'Mall' } }, { stop: { custom: 'Airport' }, leg: journey }],
  })
  for (const [i, w] of track.waypoints.entries()) {
    const expected = local(journey.points[journey.waypoints[i].index])
    const point = along(track, w.fraction)
    assert.ok(Math.hypot(...point.map((x, j) => x - expected[j])) < 0.01)
  }
  assert.match(track.waypoints.at(-1).label, /Transfer/)
  const inbound = await run(airport, mall)
  assert.deepEqual(
    inbound.rides.map((r) => r.vehicle),
    ['train', 'bus'],
  )
  assert.equal(fareQuote(taps(inbound.rides)).regular, 500)
  assert.ok(inbound.rides[1].boardAt > inbound.rides[0].alightAt)
})
test('walking cap and step-free station searches use separate results and departure times', async () => {
  const { run, files } = fixture()
  assert.equal(await run(mall, airport, 'fastest', 9), undefined)
  const route = await run(mall, airport, 'least', 10)
  const accessible = await run(mall, airport, 'least', undefined, true)
  assert.equal(!!accessible.steps, false)
  assert.equal(accessible.accessible, true)
  assert.match(accessible.rides[1].entry, /verify entrance/)
  assert.ok(accessible.rides[1].boardAt > route.rides[1].boardAt)
  assert.equal(accessible.walkMinutes, 16)
  assert.ok(files.includes(transit.entries))
  assert.equal(await run(mall, airport, 'least', 10, true), undefined)
  const later = await run(mall, airport, 'fastest', undefined, false, 672)
  assert.ok(later.rides[0].boardAt > route.rides[0].boardAt)
  assert.equal(await run(mall, airport, 'fastest', undefined, false, 1440), undefined)
})
test('rankings use actual scheduled alternatives, including a street change and fewer transfers', async () => {
  const { run, files } = fixture()
  const route = await run(park, town)
  assert.match(route.choices.fastest.lines, /Blue.*Red/)
  assert.ok(route.choices.fastest.minutes < route.choices.least.minutes)
  assert.ok(route.choices.fastest.walking > route.choices.least.walking)
  assert.equal(route.choices.cheapest.fare, 225)
  assert.ok(route.waypoints.some((w) => w.label.includes('Change trains')))
  assert.ok(!files.includes(city.walk) && !files.includes(city.road))
  const one = { ...route, rides: [route.rides[0]], minutes: route.minutes + 10 }
  const ranks = rankJourneys([one, route])
  assert.equal(ranks.fewest, one)
  assert.equal(ranks.fastest, route)
  assert.equal(rankJourneys([one, route], 1), undefined)
})
test('Ventra windows cover two further taps, expire at two hours and skip in-station train changes', () => {
  const tapsAt = (...times) => times.map((at) => ({ at, cents: 225 }))
  assert.equal(fareQuote(tapsAt(100, 200, 300, 400)).regular, 450)
  assert.equal(fareQuote(tapsAt(0, 7199)).regular, 225)
  assert.equal(fareQuote(tapsAt(0, 7200)).regular, 450)
  assert.equal(
    taps(
      [
        { vehicle: 'train', boardAt: 100 },
        { vehicle: 'train', boardAt: 300, through: true },
      ],
      2,
    )[0].at,
    86500,
  )
  assert.equal(
    taps([
      { vehicle: 'train', boardAt: 100 },
      { vehicle: 'train', boardAt: 300, through: true },
    ]).length,
    1,
  )
  assert.deepEqual(fareQuote([]).tickets, [])
})
test('pass comparison uses rolling validity across days, group rates and single rides outside a pass', () => {
  const tap = (at) => ({ at, cents: 250 })
  const quote = fareQuote([tap(86400 + 4500), tap(86400 + 17000), tap(82800), tap(5 * 86400)])
  assert.equal(quote.best, 750)
  assert.equal(quote.regular, 1000)
  assert.deepEqual(quote.tickets, [{ at: 82800, days: 1 }])
  assert.deepEqual(
    [...quote.daily],
    [
      [1, 250],
      [2, 500],
      [6, 250],
    ],
  )
  const many = (n) =>
    Array.from({ length: n }, (_, d) => [0, 12000, 24000].map((s) => tap(d * 86400 + s))).flat()
  assert.equal(fareQuote(many(7)).best, 2000)
  assert.equal(fareQuote(many(30)).best, 7500)
  assert.equal(fareQuote(many(60)).best, 15000)
})
test('trip-wide travel preferences preserve reservations, stays and custom days', () => {
  const text = 'Avoid driving and keep walking under 15 minutes'
  const prefs = interpret(text, 'travel').change
  assert.equal(prefs.transport, 'Public transit')
  assert.equal(prefs.maxWalk, 15)
  assert.equal(prefs.noDrive, true)
  assert.equal(prefs.avoid, undefined)
  assert.equal(routingEdit('Make stop 1 a 15 minute walk'), undefined)
  assert.equal(routingEdit('Move stop 2 and avoid driving'), undefined)
  assert.equal(routingEdit('Use the fewest transfers').routeBy, 'fewest')
  assert.equal(routingEdit('Use step-free routes').access, 'Step-free')
  const source = {
    profile: { days: 2, transport: 'Drive' },
    stays: [{ custom: 'My hotel' }],
    days: { 1: { stops: [{ time: 600, locked: true, custom: 'Tour' }] } },
  }
  const preview = previewRouting(source, 1, routingEdit(text))
  assert.equal(preview.plan.days, source.days)
  assert.equal(preview.plan.stays, source.stays)
  assert.equal(preview.plan.profile.transport, 'Public transit')
  assert.equal(source.profile.transport, 'Drive')
  assert.equal(validTrip(preview.plan.profile), true)
  assert.equal(setRouting(preview.plan, {}).profile.maxWalk, undefined)
  assert.equal(validTrip({ maxWalk: 181 }), false)
  assert.equal(validTrip({ routeBy: 'imaginary' }), false)
  assert.equal(validTrip({ noDrive: 'true' }), false)
})
test('the AI worker can express a semantic preference in one call, with a validated numeric cap', async () => {
  const text =
    'I would rather spend more time riding if that saves me a change. Walk at most 12 minutes.'
  const fields = [
    { name: 'routeBy', value: 'fewest' },
    { name: 'maxWalk', value: '12' },
  ]
  const edit = {
    action: 'update_trip',
    fields,
    day: '',
    target: '',
    value: '',
    to: '',
    time: '',
    wishes: [],
    changes: [],
  }
  for (const provider of ['Groq', 'Cloudflare']) {
    let calls = 0
    const worker = makeWorker(async (_, options) => {
      calls++
      const { messages } = JSON.parse(options.body)
      assert.match(messages[0].content, /routeBy/)
      assert.deepEqual(JSON.parse(messages[1].content), { edit: true, text })
      const content = JSON.stringify(edit)
      return Response.json({ choices: [{ message: { content } }], result: { response: content } })
    })
    const response = await worker.fetch(
      new Request(sandboxOrigin + '/api/preferences', {
        method: 'POST',
        headers: { origin: sandboxOrigin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ edit: true, text }),
      }),
      {
        AI_FREE_ONLY: 'true',
        ...(provider === 'Groq'
          ? { GROQ_API_KEY: 'fixture' }
          : { CF_AI_ACCOUNT_ID: 'a'.repeat(32), CF_AI_TOKEN: 'fixture' }),
      },
    )
    const answer = await response.json()
    assert.equal(response.status, 200, JSON.stringify(answer))
    assert.equal(answer.change.routeBy, 'fewest')
    assert.equal(answer.change.maxWalk, 12)
    assert.equal(answer.scope, 'brief')
    assert.equal(calls, 1)
  }
  assert.equal(decode({ fields }, 'I want a 12 minute museum visit', date).maxWalk, undefined)
})
test('listed adult tickets replace generic USD estimates only, and dinner respects the kitchen cutoff', () => {
  const stop = { id: 'node/5169949885', duration: 60 }
  const plan = {
    profile: { days: 1, travelers: 2, currency: 'USD' },
    days: { 1: { stops: [stop] } },
    stays: [],
  }
  const settings = { meal: 25, visit: 9, ride: 0, night: 0 }
  assert.equal(forecast(plan, 1, settings).total, 32)
  plan.profile.currency = 'CAD'
  assert.equal(forecast(plan, 1, settings).total, 18)
  plan.profile.currency = 'USD'
  stop.price = 12
  assert.equal(forecast(plan, 1, settings).total, 12)
  assert.deepEqual(windows(stop.id, 2), [])
  assert.deepEqual(windows('node/1370062308', 5, true), [[720, 1380]])
  assert.deepEqual(windows('node/1370062308', 5), [[720, 1440]])
})

test('hotel-only transfers count on otherwise open days without scanning unused dates', () => {
  const plan = {
    days: { 1: { stops: [{}] }, 2: { stops: [] }, 365: { stops: [{}] } },
    stays: [
      { from: 1, until: 4 },
      { from: 4, until: 365 },
    ],
  }
  assert.deepEqual(fareDays(plan), [1, 4, 365])
  const quote = fareQuote([
    { at: 86000, cents: 225 },
    { at: 87000, cents: 250 },
  ])
  assert.deepEqual(
    [...quote.daily],
    [
      [1, 225],
      [2, 0],
    ],
  )
})
