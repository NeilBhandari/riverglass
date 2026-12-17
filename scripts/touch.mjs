import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { createPlan, schedule, setDay } from '../src/itinerary.ts'
import { routeTrack } from '../src/routeTrack.ts'

const plan = setDay(
  createPlan({
    days: 2,
    start: 'Flexible',
    travelers: 2,
    hotel: 'Flexible',
    budget: 600,
    currency: 'USD',
    lodging: true,
    flights: false,
    interests: ['Architecture'],
    pace: 'Balanced',
    transport: 'Walk',
    walking: 'Moderate walks',
    notes: 'None',
  }),
  1,
  ['relation/20437366', 'node/153361299', 'way/28292694', 'way/137060274', 'way/380868216'].map(
    (id) => ({ id, duration: 40 }),
  ),
)

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-webgl'],
})
async function check(width, height) {
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
    reducedMotion: 'no-preference',
  })
  const errors = []
  page.setDefaultTimeout(14000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url())
  })
  const input = await page.context().newCDPSession(page)
  const dispatch = (type, points) =>
    input.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(([x, y], i) => ({
        x,
        y,
        id: i,
        radiusX: 3,
        radiusY: 3,
      })),
    })
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const camera = () => page.evaluate(() => window.metrics.camera)
  const settle = () =>
    page.evaluate(
      () =>
        new Promise((done) => {
          let frames = 0
          function step() {
            if (++frames > 22) done()
            else requestAnimationFrame(step)
          }
          step()
        }),
    )
  async function gesture(from, to, back = false) {
    await dispatch('touchStart', from)
    for (const dir of back ? [1, -1] : [1]) {
      for (let i = 1; i <= 7; i++) {
        const t = dir === 1 ? i / 7 : 1 - i / 7
        await dispatch(
          'touchMove',
          from.map(([x, y], k) => [x + (to[k][0] - x) * t, y + (to[k][1] - y) * t]),
        )
      }
    }
    await dispatch('touchEnd', [])
    await settle()
  }
  const x = width * 0.5,
    y = height * 0.32
  const drag = (back = false) => gesture([[x, y]], [[x - 95, y + 12]], back)
  const moved = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
  try {
    await page.addInitScript(
      (p) =>
        localStorage.setItem(
          'riverglass.chicago.brief.v1',
          JSON.stringify({ version: 2, day: 1, plan: p }),
        ),
      plan,
    )
    await page.goto(pathToFileURL('dist/index.html').href)
    await page.waitForFunction(() => window.metrics?.frames > 6)
    const pixels = await page.locator('canvas').evaluate((c) => c.width * c.height)
    assert.ok(pixels <= Math.max(560000, width * height))
    console.log(width, height, 'render pixels', pixels)
    const start = await camera()
    await drag()
    assert.ok(Math.abs((await camera()).theta - start.theta) > 0.02, 'skyline orbits')
    assert.equal(await page.evaluate(() => window.metrics.overview.loaded), 0)
    await btn('Explore map').tap()
    await page.waitForFunction(() =>
      document.querySelector('canvas').getAttribute('aria-label').startsWith('Chicago map'),
    )
    // Start the drag before the one-second fly-in would normally finish.
    await drag()
    const pan = await camera()
    assert.ok(Math.abs(pan.x - 32) > 35, 'drag interrupts entrance')
    await gesture(
      [
        [x - 40, y],
        [x + 40, y],
      ],
      [
        [x - 100, y],
        [x + 100, y],
      ],
    )
    const zoom = await camera()
    assert.ok(zoom.range < pan.range * 0.75, 'pinch zooms')
    await gesture(
      [
        [x - 68, y],
        [x + 18, y],
      ],
      [
        [x - 12, y + 20],
        [x + 74, y + 20],
      ],
    )
    const rotated = await camera()
    assert.ok(Math.abs(rotated.theta - zoom.theta) > 0.1, 'two-finger orbit')
    await drag(true)
    assert.equal(await page.locator('.detail:visible').count(), 0, 'a returning drag is not a tap')
    await page.reload()
    await page.waitForFunction(() => window.metrics?.frames > 6)
    await btn('My trip').tap()
    await btn('Follow route').tap()
    await btn('End').tap()
    // Follow route already sets a point. Wait for End to reach the actual destination.
    const destination = routeTrack(schedule(plan, 1))[0].points.at(-1)
    await page.waitForFunction(([x, z]) => {
      const [px, pz] = window.metrics.routePoint
      return Math.hypot(px - x, pz - z) < 0.5
    }, destination)
    const landed = await camera()
    assert.ok(moved(landed, { x: destination[0], z: destination[1] }) < 0.5, 'jump centers the stop')
    await drag()
    const manual = await camera()
    assert.ok(moved(landed, manual) > 10, 'pan with itinerary open')
    await btn('End').tap()
    await settle()
    assert.ok(moved(landed, await camera()) < 0.5, 'seek recenters after panning')
    const list = page.locator('.trip-scroll:visible')
    const bounds = await list.boundingBox()
    const before = await camera()
    const scroll = await list.evaluate((el) => el.scrollTop)
    // Swipe over the sheet, away from buttons and the route slider.
    await gesture([[bounds.x + 9, bounds.y + bounds.height * 0.8]], [[bounds.x + 9, bounds.y + 3]])
    assert.ok((await list.evaluate((el) => el.scrollTop)) > scroll, 'itinerary scrolls independently')
    assert.ok(moved(before, await camera()) < 0.5, 'sheet swipe did not move camera')
    assert.equal(await page.evaluate(() => window.scrollY), 0)
    assert.deepEqual(errors, [])
    console.log(width, height, 'touch pan, pinch, orbit, route jump and independent sheet scroll passed')
  } finally {
    await page.close()
  }
}
try {
  await check(390, 844)
  await check(360, 740)
  await check(844, 390)
} finally {
  await browser.close()
}
