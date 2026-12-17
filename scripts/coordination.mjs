import { chromium } from 'playwright-core'
import { readFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { plan as transit } from './cta-sample.mjs'
import { serveTile } from './static-tile.mjs'
import { siteOrigin, sitePath, siteEndpoint } from '../shared/origin.ts'
import { sandboxOrigin } from '../shared/stay.ts'
import { currentKey, tripPrefix } from '../src/trips.ts'
const ids = ['way/124873919', 'way/147399567', 'relation/17460539', 'way/150407241']
const plan = {
  ...transit,
  title: 'Two days downtown',
  profile: { ...transit.profile, start: 'Flexible', transport: 'Walk', routeBy: undefined },
  days: {
    1: {
      timing: { start: 540, end: 840, buffer: 15, flex: 0 },
      stops: ids.map((id) => ({ id, duration: 80 })),
    },
    2: { stops: [{ id: ids[3], duration: 75 }] },
  },
}
const family = {
  ...plan,
  title: 'Family weekend',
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
const dir = process.env.RIVERGLASS_QA || 'qa'
mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl'] })
async function check(input, website = false) {
  const base = website ? siteOrigin : sandboxOrigin
  const path = website ? sitePath : '/'
  const endpoint = base + (website ? siteEndpoint : '/api/preferences')
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
    permissions: ['geolocation'],
    geolocation: { longitude: -87.809068, latitude: 41.9553377, accuracy: 10 },
  })
  page.setDefaultTimeout(24000)
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const tap = (name) => btn(name).tap()
  const shot = (name) => page.screenshot({ path: dir + '/phase22-' + name + '.png' })
  const calls = [],
    errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', async (r) => {
    const url = r.request().url()
    if (url === base + path)
      return r.fulfill({
        contentType: 'text/html',
        body: readFileSync(website ? 'dist-domain/riverglass.html' : 'dist-local/index.html'),
      })
    if (url === endpoint) {
      const body = r.request().postDataJSON()
      if (body.status) return r.fulfill({ json: { providers: [] } })
      calls.push(body)
      if (body.ctaAlerts && calls.length === 1)
        return r.fulfill({
          json: {
            asOf: '2026-12-17T12:00:00',
            notices: [
              {
                title: 'Service notice fixture',
                text: 'Verify station access',
                lines: ['Blue'],
                stations: [],
                id: '4321',
                severity: 5,
              },
              { title: 'Other bus fixture', lines: ['151'], stations: [], id: '4', severity: 1 },
            ],
            status: { Blue: 'Delays', 90: 'Normal' },
          },
        })
      return r.fulfill({ status: 503, json: { error: 'offline' } })
    }
    if (await serveTile(r, base)) return
    errors.push(url.slice(0, 96))
    return r.abort()
  })
  await page.addInitScript(
    (p) =>
      localStorage.setItem(
        'riverglass.chicago.brief.v1',
        JSON.stringify({ version: 2, day: 1, plan: p }),
      ),
    input,
  )
  try {
    await page.goto(base + path)
    await page.waitForFunction(() => window.metrics?.frames > 5)
    await tap('My trip')
    await btn('Review trip').waitFor()
    if (input === plan) {
      await tap('Review trip')
      await tap('Optimize whole trip')
      await btn('Apply changes').waitFor()
      const region = page.getByRole('region', { name: 'Compare itinerary' })
      await region.locator('summary').first().press('Enter')
      await shot('compare')
      assert.ok((await region.innerText()).includes('avoids a conflict'))
      assert.equal(calls.length, 0)
      await tap('Apply changes')
      await tap('Undo trip change')
      await btn('Review trip').waitFor()
      await page.getByLabel('Quick trip actions').fill('Optimize my trip')
      await tap('Send trip request')
      await btn('Apply changes').waitFor()
      await tap('Keep original')
    } else if (input === family) {
      await page.getByLabel('Quick trip actions').fill(example)
      await tap('Send trip request')
      await btn('Apply changes').waitFor()
      const text = await page.locator('.optimize-trip').innerText()
      assert.match(text, /American Writers Museum from day 1 to day 2/)
      assert.match(text, /6:00 PM/)
      assert.match(text, /straight-line distance/)
      await shot('conversation')
      await tap('Apply changes')
      await tap('Save trip')
      const updated = await page.evaluate(
        ([key, prefix]) => JSON.parse(localStorage.getItem(prefix + localStorage.getItem(key))).plan,
        [currentKey, tripPrefix],
      )
      assert.ok(updated.days[1].stops.some((s) => s.locked && s.time === 1080))
      assert.ok(updated.days[2].stops.some((s) => s.id === 'node/5169949885'))
      assert.deepEqual(calls, [])
    } else {
      await page.locator('.train-plan .alert-check').first().waitFor({ state: 'attached' })
      await tap('Travel mode')
      await page.getByLabel('Last completed stop').selectOption('1')
      assert.equal(calls.length, 0)
      await tap('Check CTA alerts')
      await page.getByText('Service notice fixture').waitFor()
      assert.equal(await page.getByText('Other bus fixture').count(), 0)
      await page.locator('.alert-check').scrollIntoViewIfNeeded()
      await shot('alerts')
      await tap('Refresh CTA alerts')
      await page.getByText(/Service alerts are unavailable/).waitFor()
      assert.deepEqual(calls, [{ ctaAlerts: true }, { ctaAlerts: true }])
      await page.getByText('Location & reminders', { exact: true }).tap()
      await tap('Use my location')
      await page.getByText(/away from this route/).waitFor()
      // The shopping center pin lies inside the plaza, away from the mapped street.
      await page.context().setGeolocation({ longitude: -87.8095324, latitude: 41.9561193, accuracy: 10 })
      await btn('Jump to my position').waitFor()
      await shot('location')
      const count = await page.evaluate(() => window.metrics.walking.requests)
      await tap('Jump to my position')
      await page.waitForFunction(() => window.metrics.routePoint.length === 2)
      assert.equal(await page.evaluate(() => window.metrics.walking.requests), count)
      await tap('Close route preview')
      await page.getByText('Missed a connection?', { exact: true }).tap()
      await page.getByLabel('New departure').fill('11:20')
      await tap('Replan from here')
      await btn('Apply new plan').waitFor()
      await tap('Keep original')
      assert.equal(calls.length, 2)
    }
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
    assert.deepEqual(errors, [])
    console.log(
      'PASS',
      input.title,
      website
        ? 'domain path, CTA, GPS, recovery, no routing requests for jump'
        : 'preview, apply and check',
    )
  } catch (e) {
    await shot('error')
    console.log((await page.locator('body').innerText()).slice(0, 880), errors.slice(0, 2))
    throw e
  } finally {
    await page.close()
  }
}
try {
  await check(plan)
  await check(family)
  await check(transit, true)
} finally {
  await browser.close()
}
