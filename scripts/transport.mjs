import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFileSync, mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { sandboxOrigin } from '../shared/stay.ts'
import { createPlan, setDay } from '../src/itinerary.ts'
import { serveTile } from './static-tile.mjs'
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl'] })
const dir = process.env.RIVERGLASS_QA || 'qa'
mkdirSync(dir, { recursive: true })
const plan = setDay(
  createPlan({
    days: 2,
    start: '2026-12-16',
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
    { id: 'relation/20437366', duration: 85 },
    { id: 'node/153361299', duration: 40 },
    { id: 'way/380868216', duration: 45 },
  ],
)
async function check(width, offline) {
  const page = await browser.newPage({
    viewport: { width, height: width < 500 ? 780 : 900 },
    isMobile: width < 500,
    hasTouch: width < 500,
    reducedMotion: 'reduce',
  })
  const url = offline ? pathToFileURL('dist/index.html').href : sandboxOrigin + '/'
  let denied = !offline
  const errors = [],
    assets = []
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const first = page.locator('.travel-leg').first()
  const shot = (name) => page.screenshot({ path: dir + '/' + name + '-' + width + '.png' })
  const ready = () =>
    page.waitForFunction(
      () =>
        document.querySelector('.travel-choices') &&
        !document.querySelector('.travel-choices[aria-busy=true]'),
    )
  const select = async (mode) => {
    await first
      .getByRole('button', { name: mode === 'Train' ? /^Train \+ walk,/ : new RegExp('^' + mode + ',') })
      .click()
    await ready()
  }
  page.setDefaultTimeout(16000)
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 130)))
  await page.route('**/*', async (r) => {
    const path = r.request().url()
    if (path === url)
      return offline
        ? r.continue()
        : r.fulfill({ contentType: 'text/html', body: readFileSync('dist-local/index.html') })
    if (!offline) {
      if (path === sandboxOrigin + '/api/preferences') return r.fulfill({ json: { providers: [] } })
      if (path.includes('/riverglass-walk/')) assets.push(path)
      if (denied && path.includes('/roads-')) return r.fulfill({ status: 503, body: 'Unavailable' })
      if (await serveTile(r, sandboxOrigin)) return
    }
    errors.push(path)
    return r.abort()
  })
  await page.addInitScript(
    (p) => {
      const key = 'riverglass.chicago.brief.v1'
      if (!localStorage.getItem(key))
        localStorage.setItem(key, JSON.stringify({ version: 2, plan: p, day: 1 }))
    },
    offline
      ? plan
      : setDay(plan, 1, [
          { id: 'node/353790529', duration: 40 },
          { id: 'node/153480529', duration: 40 },
          { id: 'way/190835367', duration: 45 },
        ]),
  )
  try {
    await page.goto(url)
    await page.waitForFunction(() => window.metrics?.frames > 4)
    assert.equal(assets.length, 0)
    await btn('My trip').click()
    await ready()
    if (denied) {
      assert.ok(await first.locator('.walk-leg').isEnabled())
      assert.ok(await first.getByRole('button', { name: 'Retry', exact: true }).isVisible())
      assert.ok(await first.getByRole('button', { name: /^Drive,/ }).isDisabled())
      denied = false
      await btn('Retry').evaluateAll((els) => els.forEach((el) => el.click()))
      await ready()
      assert.ok(await first.getByRole('button', { name: /^Drive,/ }).isEnabled())
    }
    console.log(width, await first.innerText())
    await first.scrollIntoViewIfNeeded()
    await shot('Travel')
    const time = () => page.locator('.visit-label em').nth(1).innerText()
    const original = await time()
    await select('Drive')
    assert.notEqual(await time(), original)
    assert.equal(await first.getAttribute('data-mode'), 'drive')
    await btn('Undo trip change').click()
    assert.equal(await time(), original)
    for (const [title, mode] of [
      ['Bike', 'bike'],
      ['Drive', 'drive'],
      ['Train', 'train'],
    ]) {
      await select(title)
      assert.equal(await first.getAttribute('data-mode'), mode)
      if (mode === 'train') {
        const details = first.locator('.train-plan')
        if (!(await details.evaluate((el) => el.open))) await details.locator('summary').click()
        assert.match(await first.innerText(), /Line\s+at/)
        if (!offline) assert.match(await first.innerText(), /Cermak-Chinatown/)
        await first.scrollIntoViewIfNeeded()
        await shot('Train')
        await btn('Save trip').click()
      }
      await first.locator('.walk-leg').click()
      await page.waitForFunction(() => window.metrics.routePoint.length === 2)
      const before = assets.length
      const jump = await btn('End').evaluate((b) => {
        const start = window.metrics.frames,
          old = window.metrics.routePoint
        b.click()
        return new Promise((done) =>
          requestAnimationFrame(() =>
            done({ frames: window.metrics.frames - start, x: window.metrics.routePoint[0] - old[0] }),
          ),
        )
      })
      assert.equal(jump.frames, 1)
      assert.ok(Math.abs(jump.x) > 1500)
      assert.equal(assets.length, before)
      await btn('Close route preview').click()
    }
    await page.reload()
    await btn('My trip').click()
    await ready()
    assert.equal(await first.getAttribute('data-mode'), 'train')
    assert.equal(await page.locator('.travel-leg').nth(1).getAttribute('data-mode'), 'walk')
    assert.equal(await first.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true)
    assert.deepEqual(errors, [])
    console.log(width, 'passed mode comparison, timings, undo, one-frame jumps and save')
  } catch (e) {
    await shot('Travel-error')
    console.log(errors.slice(0, 3), (await page.locator('body').innerText()).slice(0, 460))
    throw e
  } finally {
    await page.close()
  }
}
try {
  await check(360, false)
  await check(1380, true)
} finally {
  await browser.close()
}
