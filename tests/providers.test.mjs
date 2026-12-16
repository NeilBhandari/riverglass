import test from 'node:test'
import assert from 'node:assert/strict'
import { makeWorker } from '../worker/index.ts'
import { askPath } from '../shared/profile.ts'
import { sandboxOrigin } from '../shared/stay.ts'

const env = {
  GROQ_API_KEY: 'first',
  CF_AI_ACCOUNT_ID: 'c'.repeat(32),
  CF_AI_TOKEN: 'second',
  AI_FREE_ONLY: 'true',
}
const input = {
  topic: 'intro',
  today: '2026-12-16',
  text: 'My partner and I would love a leisurely weekend with local jazz.',
}
function post(body = input, origin = sandboxOrigin) {
  return new Request(sandboxOrigin + askPath, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}
const success = (
  fields = [
    { name: 'travelers', value: '2' },
    { name: 'days', value: '2' },
    { name: 'pace', value: 'Relaxed' },
    { name: 'interests', value: 'Live music' },
  ],
) => Response.json({ choices: [{ message: { content: JSON.stringify({ fields }) } }] })
test('provider discovery is local and fails closed', async () => {
  let n = 0
  const worker = makeWorker(async () => {
    n++
    return success()
  })
  assert.deepEqual(await (await worker.fetch(post({ status: true }), env)).json(), {
    providers: ['Groq', 'Cloudflare'],
  })
  for (const config of [{}, { ...env, AI_FREE_ONLY: 'false' }])
    assert.equal((await worker.fetch(post(), config)).status, 503)
  assert.equal((await worker.fetch(post(input, 'https://irrelevant.example'), env)).status, 403)
  for (const data of [
    { ...input, text: 'I need wheelchair access' },
    { ...input, text: 'a'.repeat(601) },
    { ...input, topic: 'notes' },
    { ...input, extra: 1 },
    { ...input, text: 'x'.repeat(5000) },
  ])
    assert.equal((await worker.fetch(post(data), env)).status, 400)
  assert.equal(n, 0)
})
test('Groq first, structured output only and no retries on success', async () => {
  const calls = []
  const worker = makeWorker(async (url, req) => {
    calls.push({ url, req })
    return success()
  })
  const res = await worker.fetch(post(), env)
  assert.deepEqual(await res.json(), {
    provider: 'Groq',
    change: { days: 2, travelers: 2, interests: ['Live music'], pace: 'Relaxed' },
  })
  assert.match(res.headers.get('Cache-Control'), /no-store/)
  assert.equal(calls.length, 1)
  const { url, req } = calls[0]
  assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions')
  assert.equal(req.headers.Authorization, 'Bearer first')
  assert.equal(req.redirect, 'error')
  const body = JSON.parse(req.body)
  assert.equal(body.response_format.json_schema.strict, true)
  assert.equal(body.model, 'openai/gpt-oss-20b')
  assert.deepEqual(JSON.parse(body.messages[1].content), input)
  assert.equal((await worker.fetch(post(), env)).status, 429)
})
test('an exhausted Groq account stops receiving requests, then Cloudflare takes over', async () => {
  let now = 1
  const calls = []
  const worker = makeWorker(
    async (url, req) => {
      calls.push({ url, req })
      return calls.length === 1 ? new Response(null, { status: 429 }) : success()
    },
    () => now,
  )
  for (let i = 0; i < 2; i++) {
    assert.equal((await (await worker.fetch(post(), env)).json()).provider, 'Cloudflare')
    now += 7000
  }
  assert.equal(calls.length, 3)
  for (const { url, req } of calls.slice(1)) {
    assert.equal(
      url,
      'https://api.cloudflare.com/client/v4/accounts/' + env.CF_AI_ACCOUNT_ID + '/ai/v1/chat/completions',
    )
    assert.equal(req.headers.Authorization, 'Bearer second')
    const body = JSON.parse(req.body)
    assert.equal(body.model, '@cf/openai/gpt-oss-20b')
    assert.equal(body.temperature, 0)
    assert.equal(body.response_format.type, 'json_schema')
    assert.equal(body.response_format.json_schema.strict, true)
    assert.deepEqual(body.response_format, JSON.parse(calls[0].req.body).response_format)
  }
})
test('the preference endpoint accepts trips over 30 days', async () => {
  const worker = makeWorker(async () => success([{ name: 'days', value: '90' }]))
  const res = await worker.fetch(post({ ...input, text: 'A 90 day Chicago trip' }), env)
  assert.equal(res.status, 200)
  assert.equal((await res.json()).change.days, 90)
})
test('reject bad provider output, unknown fields, invented text and excess bytes', async () => {
  for (const bad of [
    () => success([{ name: 'days', value: '0' }]),
    () => success([{ name: 'must', value: 'made up' }]),
    () => success([{ name: '__proto__', value: '1' }]),
    () => success([{ name: 'interests', value: '<b>' }]),
    () => new Response('x'.repeat(33000)),
    () => {
      throw new Error('first')
    },
  ]) {
    let calls = 0
    const worker = makeWorker(async () => {
      calls++
      return bad()
    })
    const res = await worker.fetch(post(), env)
    assert.equal(calls, 2)
    assert.equal(res.status, 503)
    assert.deepEqual(await res.json(), { error: 'unavailable' })
  }
})
test('protect the upstream attempt budget across calls', async () => {
  let now = 0,
    n = 0
  const worker = makeWorker(
    async () => {
      n++
      return success()
    },
    () => now,
  )
  for (let i = 0; i < 21; i++) {
    const res = await worker.fetch(post(), env)
    assert.equal(res.status, i === 20 ? 429 : 200)
    now += 7000
  }
  assert.equal(n, 20)
})
