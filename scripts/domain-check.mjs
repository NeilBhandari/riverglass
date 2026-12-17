import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { siteOrigin, sitePath, siteEndpoint } from '../shared/origin.ts'
import api from '../worker/hosted.ts'
import { createPlan } from '../src/itinerary.ts'
import { forecastUrl } from '../src/forecast.ts'
import { after, chicagoDate } from '../shared/stay.ts'
if (process.env.RIVERGLASS_API_ORIGIN) throw Error('Use the default same-origin build for this check.')
// Resolve the real domain path using the local static asset runtime. Browser
// traffic for the intended hostname is intercepted and cannot reach the internet.
process.env.CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV = 'false'
process.env.WRANGLER_SEND_METRICS = 'false'
process.env.XDG_CONFIG_HOME = resolve('.wrangler/config')
const { unstable_startWorker } = await import('wrangler')
mkdirSync('.wrangler/check-domain', { recursive: true })
const config = resolve('.wrangler/check-domain/wrangler.json')
writeFileSync(
  config,
  JSON.stringify({
    name: 'riverglass-url-test',
    compatibility_date: '2026-01-15',
    workers_dev: false,
    send_metrics: false,
    assets: {
      directory: '../../dist-domain',
      html_handling: 'auto-trailing-slash',
      not_found_handling: 'none',
    },
  }),
)
const local = await unstable_startWorker({
  config,
  dev: { remote: false, watch: false, logLevel: 'error', server: { hostname: '127.0.0.1', port: 0 } },
})
try {
  await local.ready
  const base = siteOrigin + sitePath
  const home = await local.fetch(base, { redirect: 'manual' })
  const html = await home.text()
  assert.equal(home.status, 200)
  assert.equal(html === readFileSync('dist-domain/riverglass.html', 'utf8'), true)
  assert.equal((await local.fetch(siteOrigin + '/')).status, 404)
  assert.equal((await local.fetch(siteOrigin + '/riverglass-other')).status, 404)
  const alias = await local.fetch(base + '/', { redirect: 'manual' })
  assert.ok([301, 302, 307, 308].includes(alias.status))
  assert.equal(new URL(alias.headers.get('Location'), base).pathname, sitePath)
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl'] })
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce', serviceWorkers: 'block' })
    page.setDefaultTimeout(8000)
    const plan = createPlan({
      days: 3,
      start: after(chicagoDate(), 1),
      travelers: 2,
      hotel: 'Flexible',
      budget: 600,
      currency: 'USD',
      lodging: true,
      flights: false,
      interests: ['Food'],
      pace: 'Balanced',
      transport: 'Walk',
      walking: 'Moderate walks',
      notes: 'None',
    })
    await page.addInitScript(
      (plan) =>
        localStorage.setItem(
          'riverglass.chicago.brief.v1',
          JSON.stringify({ version: 2, day: 1, plan }),
        ),
      plan,
    )
    let forecasts = 0
    const calls = [],
      other = []
    await page.route('**/*', async (route) => {
      const r = route.request()
      if (r.url() === forecastUrl) {
        forecasts++
        assert.equal(r.method(), 'GET')
        assert.equal(r.headers().referer, undefined)
        return route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' })
      }
      if (r.url() === base) return route.fulfill({ contentType: 'text/html;charset=utf-8', body: html })
      if (
        r.url().startsWith(siteOrigin + '/riverglass-city/') ||
        r.url().startsWith(siteOrigin + '/riverglass-walk/') ||
        r.url().startsWith(siteOrigin + '/riverglass-overview/')
      ) {
        assert.equal(r.method(), 'GET')
        const response = await local.fetch(r.url())
        assert.equal(response.status, 200)
        const body = Buffer.from(await response.arrayBuffer())
        assert.ok(
          body.length > 0 &&
            body.length < (r.url().includes('/riverglass-city/') ? 7 * 1024 : 512) * 1024,
        )
        return route.fulfill({
          contentType: r.url().endsWith('.jpg') ? 'image/jpeg' : 'application/octet-stream',
          body,
        })
      }
      if (r.url().startsWith(siteOrigin + '/riverglass-tiles/')) {
        assert.equal(r.method(), 'GET')
        const response = await local.fetch(r.url())
        assert.equal(response.status, 200)
        const asset = await response.json()
        assert.ok(Array.isArray(asset.buildings) && Array.isArray(asset.paths))
        return route.fulfill({ json: asset })
      }
      if (r.url() !== siteOrigin + siteEndpoint || r.method() !== 'POST') {
        other.push(r.url())
        return route.abort()
      }
      const body = r.postDataJSON()
      calls.push(body)
      const reply = await api.fetch(
        new Request(r.url(), {
          method: 'POST',
          headers: { ...r.headers(), 'CF-Connecting-IP': '192.0.2.7' },
          body: r.postData(),
        }),
        {
          SITE_ORIGIN: siteOrigin,
          AI_FREE_ONLY: 'true',
          GROQ_API_KEY: 'fixture',
          PLANNER_RATE: { limit: async () => ({ success: true }) },
          TRIP_BUDGET: {
            idFromName: () => 0,
            get: () => ({ fetch: () => Response.json({ error: 'limit' }, { status: 429 }) }),
          },
        },
      )
      return route.fulfill({
        status: reply.status,
        contentType: 'application/json',
        body: await reply.text(),
      })
    })
    await page.goto(base)
    const click = (name) => page.getByRole('button', { name, exact: true }).click()
    await page.waitForFunction(() => window.metrics?.frames > 5)
    await click('My trip')
    await page.getByRole('button', { name: 'Weather', exact: true }).waitFor()
    assert.equal(forecasts, 0)
    await click('Weather')
    await page.getByText(/Forecast unavailable/).waitFor()
    assert.equal(forecasts, 1)
    await click('Weather')
    await click('Use AI')
    const text = 'Move stop 2 to 4 pm'
    await page.getByLabel('Quick trip actions').fill(text)
    await click('Send trip request')
    await page.getByText(/AI unavailable/).waitFor()
    await click('Apply change')
    await click('Follow route')
    await page.waitForFunction(() => window.metrics.routePoint.length === 2)
    assert.deepEqual(calls, [{ status: true }, { edit: true, text }])
    assert.deepEqual(other, [])
    console.log(
      'Passed local static routing, weather outage, browser API path, quota fallback and route preview for',
      base,
    )
  } finally {
    await browser.close()
  }
} finally {
  await local.dispose()
}
