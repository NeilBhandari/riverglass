import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createPlan, schedule, setDay } from '../src/itinerary.ts'
import { routeTrack, along } from '../src/routeTrack.ts'

const dir = process.env.RIVERGLASS_QA || 'qa'
mkdirSync(dir, { recursive: true })
const base = createPlan({
  days: 3,
  start: 'Flexible',
  travelers: 2,
  hotel: 'Flexible',
  budget: 600,
  currency: 'USD',
  lodging: true,
  flights: false,
  interests: ['Architecture', 'Food'],
  pace: 'Balanced',
  transport: 'Walk',
  walking: 'Moderate walks',
  notes: 'None',
})
const plan = setDay(
  setDay(base, 2, [{ id: 'way/95486962', duration: 30 }]),
  1,
  ['node/5457071877', 'way/95486962', 'way/64388609'].map((id) => ({ id, duration: 45 })),
)
const expandedPlan = setDay(
  plan,
  1,
  ['way/380868216', 'way/150407241', 'way/137060274'].map((id) => ({ id, duration: 45 })),
)
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl'] })
async function check(width, height, expanded = false) {
  const trip = expanded ? expandedPlan : plan
  const track = routeTrack(schedule(trip, 1))
  if (expanded)
    assert.ok(
      track[0].meters > 2000 && track[0].from === 'Willis Tower' && track[0].to === 'Tribune Tower',
    )
  const mobile = width < 901
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: mobile ? 'reduce' : 'no-preference',
  })
  const errors = [],
    outbound = []
  page.setDefaultTimeout(9000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) outbound.push(r.url())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const shot = (name) =>
    page.screenshot({ path: dir + '/' + name + (mobile ? '-' + width : '') + '.png' })
  const stats = () => page.evaluate(() => window.metrics)
  const bar = page.getByLabel('Jump along route')
  const position = async (index, fraction) => {
    await page.waitForFunction(
      ([x, z]) => {
        const p = window.metrics.routePoint
        return p.length && Math.hypot(p[0] - x, p[1] - z) < 0.4
      },
      along(track[index], fraction),
    )
  }
  try {
    await page.addInitScript(
      (plan) =>
        localStorage.setItem(
          'riverglass.chicago.brief.v1',
          JSON.stringify({ version: 2, day: 1, plan }),
        ),
      trip,
    )
    await page.goto(pathToFileURL('dist/index.html').href)
    await page.waitForFunction(() => window.metrics?.frames > 5)
    await click('My trip')
    await click('Follow route')
    await position(0, 0)
    const first = await stats()
    if (expanded) {
      const seek = await button('End').evaluate((button) => {
        const start = window.metrics.frames
        button.click()
        return new Promise((resolve) =>
          requestAnimationFrame(() =>
            resolve({ frames: window.metrics.frames - start, point: window.metrics.routePoint }),
          ),
        )
      })
      assert.equal(seek.frames, 1)
      const [x, z] = along(track[0], 1)
      assert.ok(
        Math.hypot(seek.point[0] - x, seek.point[1] - z) < 0.4,
        'reached end by first rendered frame',
      )
    } else await click('End')
    await position(0, 1)
    const far = await stats()
    assert.ok(far.details.loaded > first.details.loaded && far.details.released > first.details.released)
    await click('Start')
    await position(0, 0)
    await page.getByLabel('Jump to a walking leg').selectOption('1')
    await position(1, 0)
    await page.getByLabel('Jump to a walking leg').selectOption('0')
    await position(0, 0)
    const r = await bar.boundingBox()
    const tap = (x, y) => (mobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y))
    await tap(r.x + r.width * 0.54, r.y + r.height * 0.5)
    const fraction = (await bar.inputValue()) / 1000
    assert.ok(fraction > 0.48 && fraction < 0.6, 'bar seeks directly')
    await position(0, fraction)
    await shot(expanded ? 'Across-downtown' : 'Route-jump')
    const [cx, cy] = (await stats()).routePixels
    assert.ok(cx > 0 && cx < width && cy > 0 && cy < height)
    // A desktop pan or a mobile pan from keyboard moves the route away from center.
    await page.locator('canvas').focus()
    await page.keyboard.press('ArrowLeft')
    await page.waitForFunction((x) => Math.abs(window.metrics.routePixels[0] - x) > 4, cx)
    const [x, y] = (await stats()).routePixels
    await tap(x, y)
    await page.waitForFunction((x) => Math.abs(window.metrics.routePixels[0] - x) < 2, cx)
    const old = await bar.inputValue()
    await click('Play route')
    await page.waitForFunction(
      (value) => document.querySelector('[aria-label="Jump along route"]').value !== value,
      old,
    )
    await click('Pause route')
    await click('End')
    await position(0, 1)
    await page.getByLabel('Jump to a walking leg').selectOption('2')
    await position(2, 0)
    await click('Next day')
    await page.waitForFunction(() => window.metrics.routePoint.length === 0)
    assert.equal(await bar.count(), 0)
    await click('Previous day')
    await page.locator('button.walk-leg').first().click()
    await position(0, 0)
    await click('Close route preview')
    await page.waitForFunction(() => window.metrics.routePoint.length === 0)
    assert.equal(await page.getByLabel('Quick trip actions').count(), 1)
    if (expanded) {
      await page.reload()
      await page.waitForFunction(() => window.metrics?.frames > 5)
      await click('Explore map')
      const jump = page.getByLabel('Jump to a landmark')
      assert.equal(await jump.locator('optgroup[label="Neighborhoods"] option').count(), 18)
      assert.equal(await jump.locator('optgroup[label="Landmarks"] option').count(), 30)
      await jump.selectOption('way/24800238')
      await page.getByRole('heading', { name: 'Navy Pier', exact: true }).first().waitFor()
      await shot('Navy-Pier')
      await page.reload()
      await page.waitForFunction(() => window.metrics?.frames > 5)
      await click('Explore map')
      await jump.selectOption('way/23888253')
      await page.getByRole('heading', { name: 'Millennium Park', exact: true }).first().waitFor()
      await shot('Millennium-Park')
    }
    assert.deepEqual(errors, [])
    assert.deepEqual(outbound, [])
    console.log(width, 'passed', track[0].meters, 'm', far.details)
  } catch (error) {
    console.error(
      errors,
      await page
        .locator('.route-player')
        .textContent({ timeout: 500 })
        .catch(() => 'no controls'),
    )
    await shot('Route-failure')
    throw error
  } finally {
    await page.close()
  }
}
try {
  await check(1380, 900)
  await check(390, 844)
  await check(1380, 900, true)
  await check(390, 844, true)
} finally {
  await browser.close()
}
