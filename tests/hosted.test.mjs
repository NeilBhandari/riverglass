import { test } from 'node:test'
import assert from 'node:assert/strict'
import app, { TripBudget } from '../worker/hosted.ts'
import { verifySettings } from '../scripts/deploy-ai.mjs'
import { webOrigin } from '../shared/origin.ts'

const site = 'https://portfolio.example.org'
const endpoint = 'https://planner.example.org/api/preferences'
const input = { topic: 'intro', text: 'Two days in Chicago for me.', today: '2026-12-16' }
function request(body = input, origin = site, url = endpoint) {
  return new Request(url, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.12' },
    body: JSON.stringify(body),
  })
}
const settings = {
  SITE_ORIGIN: site,
  AI_FREE_ONLY: 'true',
  GROQ_API_KEY: 'fake',
  PLANNER_RATE: { limit: async () => ({ success: true }) },
}
const store = () => {
  let usage
  return {
    storage: {
      get: async () => structuredClone(usage),
      put: async (k, v) => {
        assert.equal(k, 'usage')
        usage = structuredClone(v)
      },
    },
  }
}
test('build accepts HTTPS origins only and deployment rejects extra or placeholder secrets', () => {
  assert.equal(webOrigin(site + '/'), site)
  for (const s of [
    site + '/abc',
    site + '?id=test',
    'https://id:pass@site.example',
    'file://',
    'http://insecure.example',
    'null',
    '*',
  ])
    assert.equal(webOrigin(s), '')
  const valid = [
    'AI_FREE_ONLY=true',
    'GROQ_API_KEY=gsk_' + 'Z'.repeat(29),
    'CF_AI_ACCOUNT_ID=' + '1'.repeat(32),
    'CF_AI_TOKEN=' + 'T'.repeat(33),
  ].join('\n')
  assert.equal(verifySettings(valid), true)
  for (const unsafe of [
    valid + '\nLITEAPI_SANDBOX_KEY=example',
    valid.replace('true', 'false'),
    valid + '\nGROQ_API_KEY=x',
    valid.replace('gsk_', 'YOUR_'),
  ])
    assert.equal(verifySettings(unsafe), false)
})
test('hosted Worker accepts only a configured origin and never forwards hotel, private or invalid data', async () => {
  const env = {
    ...settings,
    TRIP_BUDGET: {
      idFromName() {
        throw Error('Unexpected upstream')
      },
    },
  }
  const preflight = await app.fetch(
    new Request(endpoint, {
      method: 'OPTIONS',
      headers: { Origin: site, 'Access-Control-Request-Method': 'POST' },
    }),
    env,
  )
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), site)
  assert.equal(preflight.headers.get('Access-Control-Allow-Headers'), 'Content-Type')
  const status = await app.fetch(request({ status: true }), env)
  assert.deepEqual(await status.json(), { providers: ['Groq'] })
  assert.match(status.headers.get('Cache-Control'), /no-store/)
  for (const origin of ['null', site + '.bad.example', 'https://foreign.example.org']) {
    const res = await app.fetch(request(input, origin), env)
    assert.equal(res.status, 403)
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), null)
  }
  assert.equal(
    (await app.fetch(request(input, site, endpoint.replace('preferences', 'stays')), env)).status,
    404,
  )
  assert.equal((await app.fetch(request(), { ...env, SITE_ORIGIN: '' })).status, 403)
  assert.equal((await app.fetch(request(), { ...env, AI_FREE_ONLY: 'false' })).status, 503)
  assert.equal((await app.fetch(request({ ...input, topic: 'notes' }), env)).status, 400)
  assert.equal((await app.fetch(request({ ...input, text: 'wheelchair access' }), env)).status, 400)
  assert.equal((await app.fetch(request({ ...input, text: 'A'.repeat(5000) }), env)).status, 400)
  assert.equal(
    (await app.fetch(request(), { ...env, PLANNER_RATE: { limit: async () => ({ success: false }) } }))
      .status,
    429,
  )
})
test('the personal site exposes one scoped API path and no other portfolio URLs', async () => {
  const site = 'https://neilbhandari.net'
  const url = site + '/riverglass/api/preferences'
  const env = { ...settings, SITE_ORIGIN: site }
  const status = async (target, origin = site) =>
    (await app.fetch(request({ status: true }, origin, target), env)).status
  assert.equal(await status(url), 200)
  for (const path of [
    '/',
    '/riverglass',
    '/riverglass/',
    '/riverglass/private',
    '/riverglass/api/stays',
    '/riverglass/api/preferences?x=1',
  ])
    assert.equal(await status(site + path), 404)
  assert.equal(await status(url, 'https://foreign.example.org'), 403)
  assert.equal(await status(url.replace('neilbhandari.net', 'example.org')), 404)
})
test('hosted edit requests require the usual budget and contain no trip data', async () => {
  const sent = []
  const env = {
    ...settings,
    TRIP_BUDGET: {
      idFromName: (name) => name,
      get: () => ({
        fetch: async (req) => {
          sent.push(await req.json())
          return Response.json({ error: 'limit' }, { status: 429 })
        },
      }),
    },
  }
  const edit = { edit: true, text: 'Move stop 1 to 2 pm' }
  assert.equal((await app.fetch(request({ ...edit, profile: {} }), env)).status, 400)
  assert.equal((await app.fetch(request({ ...edit, text: 'my passport' }), env)).status, 400)
  assert.equal((await app.fetch(request(edit), env)).status, 429)
  assert.deepEqual(sent, [edit])
})
test('budget persists across Worker restarts and leaves no chat in storage', async (t) => {
  const state = store()
  let sent = 0
  t.mock.method(globalThis, 'fetch', async () => {
    sent++
    return Response.json({
      choices: [{ message: { content: JSON.stringify({ fields: [{ name: 'days', value: '2' }] }) } }],
    })
  })
  const env = {
    ...settings,
    TRIP_BUDGET: {
      idFromName: (name) => name,
      get: (key) => {
        assert.equal(key, 'chicago-planner')
        return new TripBudget(state, settings)
      },
    },
  }
  for (let i = 0; i < 21; i++) {
    const res = await app.fetch(request(), env)
    assert.equal(res.status, i < 20 ? 200 : 429)
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), site)
  }
  assert.equal(sent, 20)
  const usage = await state.storage.get('usage')
  assert.deepEqual(Object.keys(usage).sort(), ['attempts', 'day', 'paused'])
  assert.equal(usage.attempts, 20)
  await state.storage.put('usage', { ...usage, day: '2000-01-01' })
  assert.equal((await app.fetch(request(), env)).status, 200)
  assert.equal(sent, 21)
})
test('provider cooldown survives restarts and storage errors fail closed', async (t) => {
  const state = store(),
    calls = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(new URL(url).hostname)
    return new Response('', { status: 429 })
  })
  const env = { ...settings, CF_AI_ACCOUNT_ID: 'f'.repeat(32), CF_AI_TOKEN: 'fixture' }
  for (let i = 0; i < 2; i++)
    assert.equal((await new TripBudget(state, env).fetch(request())).status, 429)
  assert.deepEqual(calls, ['api.groq.com', 'api.cloudflare.com'])
  const broken = {
    storage: {
      get: async () => undefined,
      put: async () => {
        throw Error('offline')
      },
    },
  }
  assert.equal((await new TripBudget(broken, env).fetch(request())).status, 503)
  assert.equal(calls.length, 2)
})
