import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { readFileSync, mkdirSync } from 'node:fs'
import { createPlan, setDay, schedule } from '../src/itinerary.ts'
import { routeTrack, along } from '../src/routeTrack.ts'
import { tileAt } from '../src/tileStream.ts'
import { neighborhoods } from '../src/district.ts'
import { serveTile } from './static-tile.mjs'
import { sandboxOrigin } from '../shared/stay.ts'

const dir = process.env.RIVERGLASS_QA || 'qa'
mkdirSync(dir, { recursive: true })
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
  ['relation/20437366', 'node/153361299', 'way/28292694'].map((id) => ({ id, duration: 40 })),
)
const [leg] = routeTrack(schedule(plan, 1))
const end = along(leg, 1)
const key = tileAt(end, neighborhoods.size)
const blocked = neighborhoods.tiles[key].file
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl'] })
const html = readFileSync('dist-local/index.html')
async function check(width, height) {
  const mobile = width < 901
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'reduce',
  })
  const errors = []
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  let waiting = false,
    unblocked = false
  page.setDefaultTimeout(18000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', async (route) => {
    const url = route.request().url()
    if (url === sandboxOrigin + '/api/preferences') {
      assert.deepEqual(route.request().postDataJSON(), { status: true })
      return route.fulfill({ json: { providers: [] } })
    }
    if (url === sandboxOrigin + '/') return route.fulfill({ contentType: 'text/html', body: html })
    if (url === sandboxOrigin + '/riverglass-tiles/' + blocked && !unblocked) {
      waiting = true
      await gate
      return route.fulfill({ status: 503, body: 'No detail' })
    }
    if (await serveTile(route, sandboxOrigin)) return
    errors.push(url)
    return route.abort()
  })
  await page.addInitScript(
    (p) =>
      localStorage.setItem(
        'riverglass.chicago.brief.v1',
        JSON.stringify({ version: 2, day: 1, plan: p }),
      ),
    plan,
  )
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const stats = () => page.evaluate(() => window.metrics.neighborhoods)
  const shot = (name) => page.screenshot({ path: dir + '/' + name + (mobile ? '-390' : '') + '.png' })
  try {
    await page.goto(sandboxOrigin + '/')
    await page.waitForFunction(() => window.metrics?.frames > 4)
    assert.equal((await stats()).loaded, 0)
    await btn('My trip').click()
    await btn('Follow route').click()
    await page.waitForFunction(() => window.metrics.routePoint.length === 2)
    const seek = await btn('End').evaluate((b) => {
      const start = window.metrics.frames
      b.click()
      return new Promise((resolve) =>
        requestAnimationFrame(() =>
          resolve({
            frames: window.metrics.frames - start,
            point: window.metrics.routePoint,
            ready: window.metrics.neighborhoods.ready,
          }),
        ),
      )
    })
    assert.equal(seek.frames, 1)
    assert.ok(!seek.ready.includes(key))
    assert.ok(Math.hypot(seek.point[0] - end[0], seek.point[1] - end[1]) < 0.4)
    await page.waitForTimeout(300)
    assert.ok(waiting)
    await shot('Awaiting-tile')
    unblocked = true
    release()
    await page.waitForFunction(() => window.metrics.neighborhoods.failed === 1)
    await btn('Start').click()
    await page.waitForFunction(
      (k) => window.metrics.neighborhoods.ready.includes(k),
      tileAt(along(leg, 0), neighborhoods.size),
    )
    await shot('Union-Park')
    await page.reload()
    await page.waitForFunction(() => window.metrics?.frames > 5)
    await btn('Explore map').click()
    const jump = page.getByLabel('Jump to a landmark')
    for (const name of ['West Loop', 'Old Town', 'Gold Coast']) {
      await jump.selectOption(name)
      await page.getByRole('heading', { name, exact: true }).waitFor()
      await page.waitForFunction(() => {
        const n = window.metrics.neighborhoods
        return n.ready.includes(n.center) && n.loading === 0
      })
    }
    await shot('Gold-Coast')
    if (mobile) await btn('Explore nearby places').click()
    assert.equal(await page.locator('.rows .item').count(), 4)
    await btn('Back to river walk').click()
    await btn('Preview walk').waitFor()
    const search = page.getByLabel('Search places')
    await search.fill('a')
    assert.equal(await page.locator('.rows .item').count(), 48)
    await btn('Show more places').click()
    assert.equal(await page.locator('.rows .item').count(), 96)
    await search.fill('Union Park')
    assert.ok((await page.locator('.rows .item').first().innerText()).startsWith('Union Park'))
    const final = await stats()
    assert.ok(final.peak <= 9 && final.released > 0)
    assert.deepEqual(errors, [])
    assert.equal(final.failed, 0)
    console.log(
      width,
      leg.meters,
      'm jump in one frame without detail. Loaded',
      final.loaded,
      'released',
      final.released,
      'peak',
      final.peak,
    )
  } finally {
    release()
    await page.close()
  }
}
try {
  await check(1380, 900)
  await check(390, 844)
} finally {
  await browser.close()
}
