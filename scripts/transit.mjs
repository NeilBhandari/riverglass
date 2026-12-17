import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { mkdirSync, readFileSync } from 'node:fs'
import { sandboxOrigin } from '../shared/stay.ts'
import { createPlan, setDay } from '../src/itinerary.ts'
import { serveTile } from './static-tile.mjs'
import { pathToFileURL } from 'node:url'

const dir = process.env.RIVERGLASS_QA || 'qa'
mkdirSync(dir, { recursive: true })
const plan = setDay(
  createPlan({
    days: 1,
    start: '2026-12-17',
    travelers: 2,
    hotel: 'Flexible',
    budget: 600,
    currency: 'USD',
    lodging: false,
    flights: false,
    interests: ['Architecture'],
    pace: 'Balanced',
    transport: 'Public transit',
    walking: 'Moderate walks',
    notes: 'None',
  }),
  1,
  [
    { id: 'node/353790529', duration: 40, time: 540 },
    { id: 'node/153480529', duration: 40 },
  ],
)
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl'] })
async function check(offline) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(22000)
  const url = offline ? pathToFileURL('dist-city/index.html').href : sandboxOrigin + '/'
  const requests = [],
    errors = []
  const button = (name) => page.getByRole('button', { name, exact: true })
  const leg = page.locator('.travel-leg').first()
  const choices = leg.locator('.transit-choices')
  const bus = choices.getByRole('button', { name: /Bus \+ walk/ })
  const access = choices.getByRole('button', { name: /Accessible stations/ })
  const snap = (name) => page.screenshot({ path: dir + '/CTA-' + name + '.png' })
  let deny = !offline
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 130)))
  await page.route('**/*', async (r) => {
    const path = r.request().url()
    if (path === url)
      return offline
        ? r.continue()
        : r.fulfill({ contentType: 'text/html', body: readFileSync('dist-local/index.html') })
    if (!offline) {
      if (path === sandboxOrigin + '/api/preferences') return r.fulfill({ json: { providers: [] } })
      if (/\/(bus(es)?|entrances)-/.test(path)) requests.push(path)
      if (deny && path.includes('/buses-')) return r.fulfill({ status: 503, body: 'Unavailable' })
      if (await serveTile(r, sandboxOrigin)) return
    }
    errors.push(path.slice(0, 96))
    return r.abort()
  })
  await page.addInitScript((p) => {
    const key = 'riverglass.chicago.brief.v1'
    if (!localStorage.getItem(key))
      localStorage.setItem(key, JSON.stringify({ version: 2, plan: p, day: 1 }))
  }, plan)
  const preview = async (mode) => {
    await page
      .locator('.travel-leg[data-mode="' + mode + '"] .train-plan')
      .first()
      .waitFor()
    const text = await leg.innerText()
    assert.match(text, mode === 'bus' ? /between buses/ : /CTA entrance #60016/)
    assert.match(text, mode === 'bus' ? /\$2.25/ : /elevator status/)
    assert.ok(await leg.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    if (await leg.getByText('Hide', { exact: true }).count())
      await leg.getByText('Hide', { exact: true }).tap()
    await leg.locator('.ride').first().scrollIntoViewIfNeeded()
    if (!offline) await snap(mode)
    await leg.locator('button.walk-leg').tap()
    await page.waitForFunction(() => window.metrics.routePoint.length === 2)
    const picker = page.getByLabel('Jump to a transit stop')
    await picker.waitFor()
    const result = await picker.evaluate((el) => {
      const before = window.metrics.walking.requests,
        frames = window.metrics.frames,
        point = window.metrics.routePoint.slice()
      el.value = '1'
      el.dispatchEvent(new Event('change', { bubbles: true }))
      return new Promise((done) =>
        requestAnimationFrame(() =>
          done({
            frames: window.metrics.frames - frames,
            requests: window.metrics.walking.requests - before,
            meters: Math.hypot(...window.metrics.routePoint.map((x, i) => x - point[i])),
          }),
        ),
      )
    })
    assert.equal(result.frames, 1)
    assert.equal(result.requests, 0)
    assert.ok(result.meters > 1000)
    if (!offline) await snap(mode + '-jump')
    await button('Close route preview').tap()
    console.log(mode, offline ? 'offline' : 'hosted', result)
  }
  try {
    await page.goto(url)
    await page.waitForFunction(() => window.metrics?.frames > 4)
    await button('My trip').tap()
    await choices.waitFor()
    assert.deepEqual(requests, [])
    await bus.tap()
    if (deny) {
      await bus.getByText('Retry').waitFor()
      deny = false
      await bus.tap()
    }
    await bus.getByText(/Use/).waitFor()
    await bus.tap()
    await preview('bus')
    if (!offline)
      assert.ok(
        requests.filter((f) => f.includes('/bus-')).length <= 4 &&
          !requests.some((f) => f.includes('/entrances-')),
      )
    await button('Save trip').tap()
    await page.reload()
    await button('My trip').tap()
    await page.locator('.travel-leg[data-mode="bus"] .train-plan').first().waitFor()
    await leg.getByText('Compare', { exact: true }).tap()
    await access.tap()
    await access.getByText(/Use/).waitFor()
    await access.tap()
    await preview('access')
    await page.setViewportSize({ width: 844, height: 390 })
    await leg.scrollIntoViewIfNeeded()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
    assert.ok(await leg.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    if (!offline) await snap('landscape')
    await button('Undo trip change').tap()
    await page.locator('.travel-leg[data-mode="bus"] .train-plan').first().waitFor()
    assert.deepEqual(errors, [])
    if (offline) assert.deepEqual(requests, [])
  } catch (e) {
    console.log(errors.slice(0, 3), (await leg.allInnerTexts()).join(' ').slice(0, 600), requests.length)
    await snap('error')
    throw e
  } finally {
    await page.close()
  }
}
try {
  await check(false)
  await check(true)
} finally {
  await browser.close()
}
