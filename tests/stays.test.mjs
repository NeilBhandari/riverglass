import test from 'node:test'
import assert from 'node:assert/strict'
import { makeWorker, quotes } from '../worker/index.ts'
import { sandboxOrigin, ratesPath, stayValid, initialStay, after, chicagoDate } from '../shared/stay.ts'
import { matchQuotes } from '../src/match.ts'

const stay = initialStay()
const secret = 'sand_' + crypto.randomUUID()
const env = { LITEAPI_SANDBOX_KEY: secret }
const req = (body = stay, opts = {}) =>
  new Request((opts.url ?? sandboxOrigin) + ratesPath + (opts.extra ?? ''), {
    method: opts.method ?? 'POST',
    headers: { Origin: opts.origin ?? sandboxOrigin, 'Content-Type': opts.type ?? 'application/json' },
    body: opts.method === 'GET' ? undefined : JSON.stringify(body),
  })
const hotel = { id: 'test-one', name: 'Fixture Property', latitude: 41.88895, longitude: -87.62595 }
const price = (amount, currency = 'USD') => ({ amount, currency })
const payload = (...roomTypes) => ({
  hotels: [{ ...hotel, internal: 'unsafe' }],
  data: [{ hotelId: hotel.id, roomTypes }],
})
const item = { id: 'node/test', name: 'The Fixture Property', point: [hotel.longitude, hotel.latitude] }
const hit = { ...hotel, usd: 120 }
test('stay dates use Chicago calendar days, including DST and leap years', () => {
  assert.equal(chicagoDate(new Date('2026-03-08T04:00:00Z')), '2026-03-07')
  assert.equal(after('2028-02-28', 1), '2028-02-29')
  assert.equal(stayValid(stay), true)
  for (const bad of [
    { adults: 0 },
    { adults: 1.5 },
    { adults: 5 },
    { adults: '1' },
    { checkout: stay.checkin },
    { checkout: after(stay.checkin, 29) },
    { checkin: '2029-02-31' },
    { checkin: after(chicagoDate(), -1) },
    { checkin: after(chicagoDate(), 366), checkout: after(chicagoDate(), 367) },
  ]) {
    assert.equal(stayValid({ ...stay, ...bad }), false)
  }
})
test('absent keys, non-sandbox formats, non-local access, and unsafe inputs make no calls', async () => {
  let calls = 0
  const w = makeWorker(async () => {
    calls++
    throw new Error()
  })
  for (const key of [
    undefined,
    '',
    'prod_' + crypto.randomUUID(),
    'sand_',
    'sand_ ' + crypto.randomUUID(),
    secret + '\n',
  ]) {
    assert.equal((await w.fetch(req(), { LITEAPI_SANDBOX_KEY: key })).status, 503)
  }
  for (const [request, status] of [
    [req(stay, { url: 'https://example.org' }), 403],
    [req(stay, { origin: 'https://example.org' }), 403],
    [req(stay, { method: 'GET' }), 405],
    [req(stay, { extra: '?id=1' }), 404],
    [req(stay, { extra: '/book' }), 404],
    [req(stay, { type: 'text/plain' }), 415],
    [req({ ...stay, apiKey: 'ignored' }), 400],
    [req({ ...stay, latitude: 1 }), 400],
    [req('x'.repeat(800)), 400],
    [req(null), 400],
    [req({ ...stay, adults: 12 }), 400],
  ]) {
    assert.equal((await w.fetch(request, env)).status, status)
  }
  assert.equal(calls, 0)
})
test('one fixed search per click, no redirect, no raw offers, no key or provider secrets returned', async () => {
  const calls = []
  const w = makeWorker(async (url, init) => {
    calls.push([url, init])
    return Response.json(
      payload({ offerRetailRate: price(100), suggestedSellingPrice: [price(120)], offerId: secret }),
    )
  })
  const res = await w.fetch(req(), env)
  assert.equal(res.status, 200)
  assert.match(res.headers.get('Cache-Control'), /no-store/)
  assert.deepEqual(await res.json(), { sandbox: true, quotes: [hit] })
  assert.equal(calls.length, 1)
  const [[url, init]] = calls
  assert.equal(url, 'https://api.liteapi.travel/v3.0/hotels/rates')
  assert.equal(init.method, 'POST')
  assert.equal(init.headers['X-API-Key'] === secret, true)
  assert.equal(init.redirect, 'error')
  const body = JSON.parse(init.body)
  assert.deepEqual(body.occupancies, [{ adults: 2 }])
  assert.equal(body.checkin, stay.checkin)
  assert.equal(body.checkout, stay.checkout)
  assert.equal(body.includeHotelData, true)
  assert.equal(body.currency, 'USD')
  assert.equal(body.radius, 1000)
  assert.equal(body.maxRatesPerHotel, 1)
  assert.equal(body.guestNationality, 'US')
  assert.match(body.sessionId, /^[a-f0-9-]{36}$/)
})
test('defensive filtering of malformed, foreign-currency, unlocated and out-of-area rates', () => {
  assert.deepEqual(quotes({ data: [] }), [])
  assert.equal(quotes({ error: 42, data: [] }), null)
  assert.equal(quotes({ data: [{}] }), null)
  for (const amount of [price(0), price(-1), price('99'), price(42, 'EUR'), price(NaN), null]) {
    assert.deepEqual(quotes(payload({ offerRetailRate: amount })), [])
  }
  for (const h of [{ latitude: 42 }, { longitude: null }, { id: 'other' }, { name: '' }]) {
    const data = payload({ offerRetailRate: price(45) })
    Object.assign(data.hotels[0], h)
    assert.deepEqual(quotes(data), [])
  }
  assert.equal(
    quotes(payload({ offerRetailRate: [price(120)] }, { offerRetailRate: price(109) }))[0].usd,
    109,
  )
})
test('match by name and proximity with ambiguous matches excluded', () => {
  assert.equal(matchQuotes([hit], [item]).get(item.id)?.id, hit.id)
  for (const rows of [
    [{ ...hit, latitude: hit.latitude + 0.001 }],
    [{ ...hit, name: 'Different' }],
    [hit, hit],
    [hit, { ...hit, id: 'other' }],
  ])
    assert.equal(matchQuotes(rows, [item]).size, 0)
  assert.equal(matchQuotes([hit], [item, { ...item, id: 'node/other' }]).size, 0)
})
test('provider throttling pauses local calls for a minute and retries never happen automatically', async () => {
  let now = 0,
    calls = 0
  const w = makeWorker(
    async () => {
      calls++
      return new Response(secret, { status: 429 })
    },
    () => now,
  )
  for (const [time, msg] of [
    [0, 'limited'],
    [59999, 'wait'],
    [60000, 'limited'],
  ]) {
    now = time
    const r = await w.fetch(req(), env)
    assert.equal(r.status, 429)
    assert.deepEqual(await r.json(), { error: msg })
  }
  assert.equal(calls, 2)
})
test('local rate and lifetime caps block excess calls', async () => {
  let now = 0,
    calls = 0
  const w = makeWorker(
    async () => {
      calls++
      return Response.json({ data: [] })
    },
    () => now,
  )
  for (let n = 0; n < 30; n++) {
    assert.equal((await w.fetch(req(), env)).status, 200)
    assert.equal((await w.fetch(req(), env)).status, 429)
    now += 2001
  }
  assert.deepEqual(await (await w.fetch(req(), env)).json(), { error: 'budget' })
  assert.equal(calls, 30)
})
test('provider errors and reflected credentials never reach the client', async () => {
  for (const failure of [
    () => {
      throw new Error(secret)
    },
    () => new Response(secret, { status: 401 }),
    () => new Response(secret, { status: 503 }),
    () =>
      Response.json({
        hotels: [{ ...hotel, name: secret }],
        data: payload({ offerRetailRate: price(130) }).data,
      }),
    () => new Response(secret),
  ]) {
    const w = makeWorker(failure)
    const res = await w.fetch(req(), env)
    assert.ok(!res.ok)
    assert.equal((await res.text()).includes(secret), false)
  }
})
