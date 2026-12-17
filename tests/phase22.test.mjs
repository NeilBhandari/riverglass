import { test } from 'node:test'
import assert from 'node:assert/strict'
import { schedule, validPlan } from '../src/itinerary.ts'
import { balance } from '../src/balance.ts'
import { coordinate, readCoordination } from '../src/coordinate.ts'
import { plan as sample } from '../scripts/cta-sample.mjs'
import { makeWorker } from '../worker/index.ts'
import hosted from '../worker/hosted.ts'
import { normalize } from '../worker/alerts.ts'
import { relevant, routeId } from '../shared/alerts.ts'
import { sandboxOrigin } from '../shared/stay.ts'
import { siteOrigin, siteEndpoint } from '../shared/origin.ts'
import { specialHours } from '../src/visitDates.ts'
import { hoursSource, visitHours } from '../src/hours.ts'
import { visitor } from '../src/visitor.ts'
import { hasTag } from '../src/venueInfo.ts'
import { matchPosition, nowInChicago } from '../src/liveLeg.ts'
import { world } from '../src/district.ts'
import { validIntent } from '../shared/edits.ts'
const ids = ['way/124873919', 'way/147399567', 'relation/17460539', 'way/150407241']
const runner = async (f) => f(),
  signal = new AbortController().signal,
  notify = () => {}
const plan = {
  ...sample,
  profile: { ...sample.profile, start: 'Flexible', transport: 'Walk' },
  days: {
    1: {
      timing: { start: 540, end: 840, buffer: 15, flex: 0 },
      stops: ids.map((id) => ({ id, duration: 80 })),
    },
    2: { stops: [{ id: ids[3], duration: 75 }] },
  },
}
test('optimizer resolves a real overrun, keeps each visit once, checks routes and preserves sparse dates', async () => {
  const source = structuredClone(plan)
  source.profile.days = 10000000
  const before = structuredClone(source)
  const result = await balance(source, false, runner, signal, notify)
  assert.equal(result.checked, 2)
  assert.equal(result.diff.length, 2)
  assert.equal(result.remaining, 0)
  assert.ok(schedule(source, 1).late)
  assert.ok(!schedule(result.plan, 1).late)
  assert.ok(!schedule(result.plan, 2).missing)
  const visits = (p) =>
    Object.values(p.days)
      .flatMap((d) => d.stops.map((s) => s.id))
      .sort()
  assert.deepEqual(visits(source), visits(result.plan))
  assert.deepEqual(before, source)
  assert.ok(validPlan(result.plan))
})
test('manual modes, locked appointments, missing legs and open-day opt-in constrain proposals', async () => {
  const source = structuredClone(plan)
  delete source.days[2]
  const open = await balance(source, false, runner, signal, notify)
  assert.equal(open.plan, undefined)
  assert.ok((await balance(source, true, runner, signal, notify)).plan?.days[2].stops.length)
  source.days[1].modes = { explicit: 'walk' }
  assert.equal((await balance(source, true, runner, signal, notify)).plan, undefined)
  delete source.days[1].modes
  assert.equal((await balance(source, true, runner, signal, notify, () => undefined)).plan, undefined)
  source.days[1].stops.forEach((s, i) => Object.assign(s, { time: 540 + i * 90, locked: true }))
  assert.equal((await balance(source, true, runner, signal, notify)).plan, undefined)
  await assert.rejects(balance(source, true, runner, AbortSignal.abort(), notify), {
    name: 'AbortError',
  })
})
const family = {
  ...plan,
  days: {
    1: {
      stops: [
        { id: ids[0], duration: 40 },
        { id: 'node/5169949885', duration: 60 },
        { id: 'node/8561339618', time: 1080, duration: 70 },
      ],
    },
    2: { stops: [{ id: ids[2], duration: 35 }] },
  },
}
const example =
  "We're running an hour late. Move the museum to tomorrow, keep tonight's rooftop dinner, and find something nearby for the kids."
test('one conversational preview respects the selected day, real mapped family stops and an original booking', async () => {
  const original = structuredClone(family)
  const request = readCoordination(example, family, 1)
  assert.equal(request.delay.minutes, 60)
  const result = await coordinate(family, 1, request, 0, runner, signal, notify)
  assert.ok(result.plan, result.issue)
  assert.equal(result.diff.length, 2)
  const next = result.plan
  assert.equal(next.days[1].timing.start, 600)
  assert.ok(next.days[2].stops.some((s) => s.id === 'node/5169949885'))
  const dinner = next.days[1].stops.at(-1)
  assert.equal(dinner.time, 1080)
  assert.equal(dinner.locked, true)
  assert.ok(next.days[1].stops[0].id)
  assert.ok(!['node/8561339618', 'node/5169949885'].includes(next.days[1].stops[0].id))
  assert.deepEqual(family, original)
  assert.ok(validPlan(next))
})
test('partial, impossible or retroactive conversational changes never commit', async () => {
  for (const [text, done] of [
    ['Running 40 minutes late. Move stop 1 to tomorrow.', 1],
    ['Running 40 minutes late. Move stop 2 to day 8.', 0],
    ['Running 12 hours late. Keep stop 3.', 0],
    ['Running 10 min late. Move stop 7 to day 2.', 0],
  ]) {
    const request = readCoordination(text, family, 1)
    const result = await coordinate(family, 1, request, done, runner, signal, notify)
    assert.ok(result.issue, text)
    assert.equal(result.plan, undefined)
  }
  assert.equal(readCoordination("Don't optimize my trip", plan, 1), undefined)
  assert.equal(readCoordination('Rebalance our entire itinerary', plan, 1).kind, 'balance')
  const intent = { action: 'optimize', time: '', target: '', value: '', day: '', to: '' }
  assert.ok(validIntent(intent, 'Spread out the whole trip'))
  assert.equal(readCoordination('Use all our time better', plan, 1, intent).kind, 'balance')
})
test('date-specific hours override weekly availability during actual scheduling', () => {
  const id = 'node/6423952898'
  const date = { start: '2026-12-24' }
  assert.equal(visitor(id).admissionUSD, 15)
  assert.deepEqual(visitHours(id, 4, date, false, 1), [[600, 900]])
  assert.deepEqual(visitHours(id, 5, date, false, 2), [])
  assert.deepEqual(visitHours(id, 6, date, false, 3), [[600, 1140]])
  assert.equal(hoursSource(id, date.start, 2), 'Date-specific hours')
  assert.ok(hasTag({ id: 'node/1719743443' }, 'Vegan'))
  assert.ok(hasTag({ id: 'way/210537354' }, 'Wheelchair access'))
  const trial = {
    ...plan,
    profile: { ...plan.profile, ...date },
    days: { 2: { stops: [{ id, duration: 75 }] } },
  }
  assert.ok(schedule(trial, 2).stops[0].warnings.includes('Closed on this day'))
  assert.deepEqual(specialHours('node/8978674855', '2026-12-25'), [[720, 1080]])
  assert.equal(specialHours('node/2979738790', '2027-04-25'), undefined)
})
const header = { TimeStamp: '2026-12-17T10:25:00', ErrorCode: '0' }
const alerts = {
  CTAAlerts: {
    ...header,
    Alert: [
      {
        AlertId: '12',
        Headline: 'Detour',
        ShortDescription: 'Check service',
        ImpactedService: { Service: { ServiceType: 'B', ServiceId: '90' } },
      },
      {
        AlertId: 42,
        Headline: 'Elevator',
        ImpactedService: { Service: { ServiceType: 'T', ServiceName: 'Clark/Lake' } },
      },
    ],
  },
}
const routes = {
  CTARoutes: {
    ...header,
    ErrorCode: ['0', '0'],
    RouteInfo: [
      { ServiceId: '90', RouteStatus: 'Change' },
      { ServiceId: 'Blue', RouteStatus: 'Normal' },
    ],
  },
}
const send = async (url) => Response.json(url.includes('alerts.aspx') ? alerts : routes)
test('CTA route names and station alerts match locally and bad feeds fail closed', () => {
  const b = normalize(alerts, routes)
  assert.equal(relevant(b, [{ vehicle: 'bus', line: '#90 Harlem · North' }]).length, 1)
  assert.equal(
    relevant(b, [{ vehicle: 'train', line: 'Blue', from: 'Clark/Lake', to: 'Damen' }])[0].id,
    '42',
  )
  assert.equal(relevant(b, [{ vehicle: 'bus', line: '#9 Ashland' }]).length, 0)
  assert.equal(routeId('Brown'), 'Brn')
  assert.throws(() => normalize({}, routes))
  assert.throws(() => normalize(alerts, {}))
})
const request = (origin, path, body = { ctaAlerts: true }) =>
  new Request(origin + path, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '127.0.0.1' },
    body: JSON.stringify(body),
  })
test('local CTA uses two fixed public URLs across concurrent reads, no credentials, no AI requests', async () => {
  const calls = []
  const server = makeWorker(async (url, opts) => {
    calls.push(url)
    assert.deepEqual(opts.headers, { Accept: 'application/json' })
    return send(url)
  })
  const fetch = () => server.fetch(request(sandboxOrigin, '/api/preferences'), {})
  const [a, b] = await Promise.all([fetch(), fetch()])
  assert.equal(a.status, 200)
  assert.deepEqual(await a.json(), await b.json())
  assert.equal(calls.length, 2)
  assert.ok(calls.every((url) => url.startsWith('https://www.transitchicago.com/api/1.0/')))
  assert.equal(
    (
      await server.fetch(
        request(sandboxOrigin, '/api/preferences', { ctaAlerts: true, location: 'private' }),
        {},
      )
    ).status,
    400,
  )
  assert.equal(calls.length, 2)
})
test('website CTA passes through the existing origin and rate checks without an AI allowance', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url)
    return send(url)
  })
  const env = {
    SITE_ORIGIN: siteOrigin,
    AI_FREE_ONLY: 'true',
    PLANNER_RATE: { limit: async () => ({ success: true }) },
  }
  const res = await hosted.fetch(request(siteOrigin, siteEndpoint), env)
  assert.equal(res.status, 200)
  assert.equal((await res.json()).notices.length, 2)
  assert.equal(calls.length, 2)
  const denied = await hosted.fetch(request(siteOrigin, siteEndpoint), {
    ...env,
    PLANNER_RATE: { limit: async () => ({ success: false }) },
  })
  assert.equal(denied.status, 429)
})
test('location progress and ETA use the saved path and reject imprecise or distant readings', () => {
  const leg = {
    points: [
      [0, 0],
      [1000, 0],
    ],
    offsets: [0, 1000],
    length: 1000,
    meters: 1000,
    minutes: 20,
    sections: [{ fraction: 0, label: 'Walk' }],
  }
  const [longitude, latitude] = world([500, 0])
  const mid = matchPosition(leg, { longitude, latitude, accuracy: 10 }, 600)
  assert.equal(mid.left, 500)
  assert.equal(mid.eta, 610)
  assert.ok(matchPosition(leg, { longitude, latitude, accuracy: 900 }, 600).error)
  assert.ok(matchPosition(leg, { longitude: 0, latitude: 0, accuracy: 10 }, 600).error)
  assert.equal(nowInChicago(new Date('2026-12-17T17:00:00Z')), 660)
})
