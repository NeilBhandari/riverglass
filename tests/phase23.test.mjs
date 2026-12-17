import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture, park, town, mall, airport, date } from './ctaFixture.mjs'
import { plan as sample } from '../scripts/cta-sample.mjs'
import { lineToken, stationToken, blocked, validAvoid } from '../shared/alerts.ts'
import { providerIntent } from '../shared/edits.ts'
import { readCoordination } from '../src/coordinate.ts'
import { detour, readDetour } from '../src/detour.ts'
import { chooseMode, validPlan, schedule } from '../src/itinerary.ts'
import { blank, backup, importTrip } from '../src/trips.ts'
import { forecast } from '../src/budget.ts'
import { hasTag } from '../src/venueInfo.ts'
import { visitHours } from '../src/hours.ts'
import { visitor } from '../src/visitor.ts'

const signal = new AbortController().signal
const names = (w) => w?.rides.map((i) => i.line)
test('CTA exclusions participate in timetable search and never poison the original geometry', async () => {
  const { run } = fixture()
  const find = (a, b, ...avoid) => run(a, b, 'fastest', undefined, false, 660, signal, avoid)
  const normal = await run(park, town)
  assert.deepEqual(names(normal), ['Blue', 'Red'])
  const alternate = await find(park, town, lineToken('Blue Line'))
  assert.equal((await run(park, town)).points, normal.points)
  assert.match(names(alternate)[0], /^#72 /)
  assert.ok(alternate.minutes > normal.minutes)
  const skip = await find(park, town, stationToken('Damen station'))
  assert.ok(skip.rides.every((r) => !blocked(['station:damen'], r)))
  const bus = await find(mall, town, lineToken('#78 Montrose'))
  assert.ok(bus.rides.length && !names(bus).some((l) => l.startsWith('#78 ')))
  assert.equal(await find(mall, airport, 'line:Blue'), undefined)
  assert.equal(await run(park, town, 'fastest', 2, false, 660, signal, ['line:Blue']), undefined)
  assert.deepEqual((await run(park, town)).points, normal.points)
})
test('CTA entrance filter can use a bus alternative, without claiming step-free curb access', async () => {
  const { run } = fixture()
  const result = await run(park, town, 'least', undefined, false, 660, signal, ['doors'])
  assert.ok(result.accessible && !result.steps)
  assert.ok(
    result.rides.every(
      (r) =>
        r.vehicle === 'bus' ||
        ((!r.entry || r.entry.includes('CTA entrance #')) &&
          (!r.exit || r.exit.includes('CTA entrance #'))),
    ),
  )
  assert.equal(await run(mall, airport, 'fastest', undefined, false, 660, signal, ['doors']), undefined)
  const cancel = new AbortController()
  cancel.abort()
  await assert.rejects(run(park, town, 'fastest', undefined, false, 660, cancel.signal, ['line:Red']), {
    name: 'AbortError',
  })
})
const ids = ['way/124873919', 'way/150407241', 'relation/17460539']
const key = ids[0] + '|' + ids[1] + '|0'
const source = {
  ...sample,
  profile: { ...sample.profile, start: date },
  days: {
    1: {
      modes: { [key]: 'fastest' },
      stops: [
        { id: ids[0], duration: 30, time: 600 },
        { id: ids[1], duration: 35 },
        { id: ids[2], duration: 40, locked: true, time: 800 },
      ],
    },
    2: { stops: [{ id: ids[1], duration: 40 }] },
  },
}
const look = (a, b, mode, d, t, limit, access, avoid) => {
  if (!a || !b) return
  const diverted = avoid?.includes('line:Blue')
  const minutes = diverted ? 35 : 12
  return {
    minutes,
    meters: 410,
    points: [
      [0, 1],
      [1, 2],
    ],
    mode,
    walkMinutes: 4,
    rides:
      mode === 'fastest'
        ? [{ line: diverted ? 'Red' : 'Blue', vehicle: 'train', from: 'Clark/Lake', to: 'Lake' }]
        : undefined,
  }
}
const run = (plan, req, done = 1, lookup = look) =>
  detour(
    plan,
    1,
    req,
    done,
    (f) => f(),
    signal,
    () => {},
    lookup,
  )
const phrase =
  "We're already 30 minutes behind after stop 1. Find another way to get there, skip something if necessary, but keep stop 3."
test('compound recovery keeps the completed stop, checks the booking and saves only public constraints', async () => {
  const req = readCoordination(phrase, source, 1)
  assert.equal(req.kind, 'detour')
  assert.equal(req.after, 1)
  assert.equal(req.minutes, 30)
  assert.ok(req.skip)
  const prev = structuredClone(source)
  const result = await run(source, req)
  assert.ok(result.plan, result.issue)
  assert.equal(result.plan.days[1].stops.length, 3)
  assert.deepEqual(result.plan.days[1].stops[2], source.days[1].stops[2])
  assert.equal(result.plan.days[1].stops[0].waitAfter, 30)
  assert.equal(result.plan.days[2], source.days[2])
  assert.deepEqual(source, prev)
  assert.deepEqual(result.plan.days[1].detours[key], ['line:Blue'])
  assert.deepEqual(names(result.preview.view.connections[1].leg), ['Red'])
  const raw = backup({ ...blank(), title: source.title, plan: result.plan, profile: source.profile })
  assert.ok(!raw.includes(phrase))
  const next = importTrip(raw).plan
  assert.deepEqual(names(schedule(next, 1, look).connections[1].leg), ['Red'])
  assert.equal(chooseMode(next, 1, key, 'walk').days[1].detours[key], undefined)
  assert.equal(
    validPlan({ ...source, days: { 1: { ...source.days[1], detours: { [key]: ['line:foo&'] } } } }),
    false,
  )
  assert.equal(validAvoid(['line:Blue', 'line:Blue']), false)
})
test('recovery tries a skip only when necessary and never removes a timed, priced or completed stop', async () => {
  const plan = structuredClone(source)
  plan.days[1].stops[2].time = 710
  const req = readDetour(phrase, plan, 1)
  assert.equal((await run(plan, { ...req, skip: false })).plan, undefined)
  const shorter = await run(plan, req)
  assert.ok(shorter.plan, shorter.issue)
  assert.equal(shorter.plan.days[1].stops.length, 2)
  assert.deepEqual(
    shorter.plan.days[1].stops.map((s) => s.id),
    [ids[0], ids[2]],
  )
  assert.match(shorter.notes.join(' '), /Skip Tribune Tower/)
  plan.days[1].stops[1].price = 10
  assert.equal((await run(plan, req)).plan, undefined)
  assert.equal((await run(plan, req, 2)).plan, undefined)
})
test('semantic provider references must be quoted and match an upcoming service', async () => {
  const text = 'Can we bypass Clark/Lake on our way there?'
  const raw = { action: 'reroute', day: '', value: '', time: '', to: '', target: 'Clark/Lake' }
  assert.equal(providerIntent({ ...raw, target: 'Red Line' }, text), undefined)
  const req = readCoordination(text, source, 1, providerIntent(raw, text))
  assert.equal(req.service, 'Clark/Lake')
  assert.equal((await run(source, { ...req, service: 'Unknown' })).plan, undefined)
  assert.equal((await run(source, req)).plan, undefined) // Mock route still uses Clark/Lake
  assert.ok(readDetour("Don't avoid the Blue Line", source, 1).error)
  assert.ok(readDetour('Avoid the Red Line tomorrow', source, 1).error)
  assert.equal(
    (
      await run(source, { kind: 'detour', avoid: ['line:Blue'] }, 1, (...args) =>
        args[7] ? undefined : look(...args),
      )
    ).plan,
    undefined,
  )
})
test('a rain and delay request swaps the flexible outdoor visit while keeping the booking', async () => {
  const plan = {
    ...sample,
    profile: { ...sample.profile, transport: 'Walk', start: '2027-01-12', notes: 'None' },
    days: {
      1: {
        stops: [
          { id: 'way/23888253', duration: 60 },
          { id: 'way/28292694', time: 930, duration: 45, locked: true },
        ],
      },
    },
  }
  const req = readDetour(
    "It's raining and we're 30 minutes late. Find an indoor alternative and keep stop 2.",
    plan,
    1,
  )
  assert.ok(req.indoor && !req.weather)
  const result = await detour(
    plan,
    1,
    req,
    0,
    (f) => f(),
    signal,
    () => {},
  )
  assert.ok(result.plan, result.issue)
  assert.match(result.notes[0], /Indoor alternative/)
  assert.notEqual(result.plan.days[1].stops[0].id, plan.days[1].stops[0].id)
  assert.equal(result.preview.view.timing.start, 570)
  assert.deepEqual(result.plan.days[1].stops[1], plan.days[1].stops[1])
  assert.ok(readDetour('Reroute around the Silver Line', plan, 1).error)
})
test('venue date, budget, menu and accessibility evidence reach the planner', () => {
  const id = 'way/33769411'
  assert.equal(visitor(id).admissionUSD, 14.5)
  const plan = {
    ...sample,
    days: { 1: { stops: [{ id, duration: 60 }] } },
    profile: { ...source.profile, days: 1, start: '2027-01-13' },
  }
  const wed = forecast(plan, 1)
  assert.equal(forecast({ ...plan, profile: { ...plan.profile, start: date } }, 1).total - wed.total, 29)
  assert.deepEqual(visitHours('node/3575515095', 2, { start: '2026-12-22' }, false, 1), [])
  assert.deepEqual(visitHours('node/3575515095', 2, { start: '2027-01-05' }, false, 1), [[600, 990]])
  assert.ok(hasTag({ id: 'way/143139313' }, 'Wheelchair access'))
  assert.ok(hasTag({ id: 'node/10034726486' }, 'Vegan'))
  assert.ok(hasTag({ id: 'way/163944704' }, 'Gluten-free'))
  assert.deepEqual(visitHours('way/210308110', 4, { start: '2026-12-17' }, false, 1), [[780, 1200]])
  assert.deepEqual(visitHours('way/210308110', 4, { start: '2026-12-24' }, false, 1), [[660, 900]])
  assert.deepEqual(visitHours('way/210259386', 4, { start: '2026-12-31' }, false, 1), [])
  assert.equal(visitor('node/10873137225').admissionUSD, 10)
})
