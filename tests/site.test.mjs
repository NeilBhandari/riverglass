import { test } from 'node:test'
import assert from 'node:assert/strict'
import site from '../worker/site.ts'
import { siteEndpoint, siteOrigin, sitePath } from '../shared/origin.ts'

test('the portfolio link lands on the path used by the online planner', async () => {
  for (const path of ['/Riverglass', '/Riverglass/']) {
    const result = await site.fetch(new Request(siteOrigin + path + '?day=2'), {})
    assert.equal(result.status, 308)
    assert.equal(result.headers.get('location'), siteOrigin + sitePath + '?day=2')
  }
})

test('only the scoped planner endpoint accepts a provider check', async () => {
  const env = {
    SITE_ORIGIN: siteOrigin,
    AI_FREE_ONLY: 'true',
    GROQ_API_KEY: 'test-only',
    PLANNER_RATE: { limit: async () => ({ success: true }) },
  }
  const check = (path, origin = siteOrigin) =>
    site.fetch(
      new Request(siteOrigin + path, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.1' },
        body: JSON.stringify({ status: true }),
      }),
      env,
    )
  const result = await check(siteEndpoint)
  assert.equal(result.status, 200)
  assert.deepEqual(await result.json(), { providers: ['Groq'] })
  assert.equal((await check(siteEndpoint, 'https://example.org')).status, 403)
  for (const path of ['/api/preferences', '/riverglass/api/stays', '/Riverglass']) {
    assert.equal((await check(path)).status, 404)
  }
})
