import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { serveTile } from './static-tile.mjs'
import { legacyKey } from '../src/trips.ts'
import { forecastUrl } from '../src/forecast.ts'
const base = 'http://127.0.0.1:8787'
const dir = process.env.RIVERGLASS_QA || 'qa'
mkdirSync(dir, { recursive: true })
const plan = {
  title: 'A day around the Loop',
  profile: {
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
  },
  stays: [],
  days: {
    1: {
      stops: [
        { id: 'way/23888253', time: 600, duration: 60 },
        { id: 'way/28292694', time: 930, duration: 45, locked: true },
      ],
    },
    2: { stops: [{ id: 'way/224231352', time: 600, duration: 45 }] },
  },
}
const hours = [12, 13].flatMap((day) =>
  Array.from({ length: 14 }, (_, i) => ({
    startTime: '2027-01-' + day + 'T' + String(8 + i).padStart(2, '0') + ':00:00-06:00',
    temperature: i === 2 ? 40 : 54,
    temperatureUnit: 'F',
    probabilityOfPrecipitation: { value: i === 2 ? 85 : 5 },
    shortForecast: i === 2 ? 'Rain' : 'Partly Sunny',
  })),
)
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-webgl'],
})
try {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  p.setDefaultTimeout(15000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.clock.setFixedTime(new Date('2027-01-12T14:05:00Z'))
  let forecasts = 0,
    deny = true
  await p.route('**/*', async (r) => {
    const u = r.request().url()
    if (u === base + '/')
      return r.fulfill({ body: readFileSync('dist-local/index.html'), contentType: 'text/html' })
    if (u === base + '/api/preferences') return r.fulfill({ json: { providers: [] } })
    if (u === forecastUrl) {
      forecasts++
      assert.equal(r.request().headers()['referer'], undefined)
      return r.fulfill({
        status: deny ? 503 : 200,
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: { properties: { updateTime: '2027-01-12T14:00:00Z', periods: hours } },
      })
    }
    if (await serveTile(r, base)) return
    errors.push(u.slice(0, 70))
    return r.abort()
  })
  await p.addInitScript(
    ([key, plan]) => localStorage.setItem(key, JSON.stringify({ version: 2, plan, day: 1 })),
    [legacyKey, plan],
  )
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const click = (name) => btn(name).click()
  const shot = async (name) => {
    await p.locator('.day-tools').evaluate((el) => el.scrollIntoView({ block: 'start' }))
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0)
    assert.equal(await p.locator('.day-advice').evaluate((el) => el.scrollWidth - el.clientWidth), 0)
    await p.screenshot({ path: dir + '/Day-' + name + '.png' })
  }
  await p.goto(base)
  await p.waitForFunction(() => window.metrics?.frames > 4)
  await click('My trip')
  await btn('Follow route').waitFor()
  assert.equal(forecasts, 0)
  await click('Weather')
  await p.getByText(/Forecast unavailable/).waitFor()
  assert.equal(await btn('Indoor alternatives').count(), 1)
  deny = false
  await click('Retry')
  await p.getByText('Outdoor plans may be affected.').waitFor()
  await shot('Weather')
  assert.equal(forecasts, 2)
  await click('Try 9:00 AM')
  await click('Change time')
  await btn('Follow route').waitFor()
  assert.match(await p.locator('.visit-label').first().innerText(), /9:00 AM/)
  await click('Undo trip change')
  await click('Weather')
  await click('Indoor alternatives')
  const picks = p.locator('.day-picks button')
  await picks.first().waitFor()
  const replacement = (await picks.first().innerText()).split(' · ')[0]
  await picks.first().click()
  await btn('Swap stop').waitFor()
  assert.match(await p.locator('.visit-label').first().innerText(), /Millennium Park/)
  await shot('Preview')
  await click('Swap stop')
  await btn('Follow route').waitFor()
  assert.ok((await p.locator('.visit-label').first().innerText()).includes(replacement))
  assert.match(await p.locator('.visit-label').last().innerText(), /Locked/)
  await click('Meals')
  await click('Find lunch')
  await picks.first().waitFor()
  await shot('Lunch')
  await picks.first().click()
  await click('Add lunch')
  await btn('Follow route').waitFor()
  assert.equal(await p.locator('.visit').count(), 3)
  await click('Follow route')
  const jump = await btn('End').evaluate((b) => {
    const {
      frames,
      walking: { requests },
    } = window.metrics
    b.click()
    return new Promise((resolve) =>
      requestAnimationFrame(() =>
        resolve([
          window.metrics.frames - frames,
          window.metrics.walking.requests - requests,
          window.metrics.routePoint?.length,
        ]),
      ),
    )
  })
  assert.deepEqual(jump, [1, 0, 2])
  await click('Next day')
  await click('Weather')
  await p.getByText('Outdoor plans may be affected.').waitFor()
  assert.equal(forecasts, 2)
  assert.equal(await p.locator('.visit').count(), 1)
  await p.setViewportSize({ width: 844, height: 390 })
  await shot('Landscape')
  const scene = await p.locator('.scene').boundingBox()
  const itinerary = await p.locator('.planner.itinerary').boundingBox()
  assert.ok(scene.width >= 390 && scene.height >= 380 && itinerary.x >= scene.width - 1)
  assert.deepEqual(errors, [])
  console.log(
    'Mobile forecast outage and retry, time change, undo, indoor preview, lunch, cached next day and single-frame route jump passed',
  )
} finally {
  await browser.close()
}
