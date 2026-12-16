import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { readFileSync, mkdirSync } from 'node:fs'
import { createPlan, setDay, schedule } from '../src/itinerary.ts'
import { routeTrack, along } from '../src/routeTrack.ts'
import { overviewAt } from '../src/overview.ts'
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
const twoDays = setDay(
  plan,
  2,
  ['way/124873919', 'way/147399567'].map((id) => ({ id, duration: 40 })),
)
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl'] })
const html = readFileSync('dist-local/index.html')
async function check(width, height) {
  const mobile = width < 901
  const trip = mobile
    ? setDay(
        { ...twoDays, stays: [] },
        1,
        ['node/353790529', 'node/153480529'].map((id) => ({ id, duration: 40 })),
      )
    : twoDays
  const [leg] = routeTrack(schedule(trip, 1))
  const end = along(leg, 1)
  const area = overviewAt(end, 1200)
  const key = tileAt(end, neighborhoods.size)
  const blocked = neighborhoods.tiles[key].file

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
  let unblockWalk
  const walkingGate = new Promise((resolve) => {
    unblockWalk = resolve
  })
  let walkCount = 0,
    denyWalk = true,
    sealed = false
  let markLate
  const stale = new Promise((resolve) => {
    markLate = resolve
  })
  let releaseLate
  const late = new Promise((resolve) => {
    releaseLate = resolve
  })
  let overviewReads = 0,
    held = 0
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
    if (url.startsWith(sandboxOrigin + '/riverglass-overview/')) {
      overviewReads++
      if (!unblocked && url.startsWith(sandboxOrigin + '/riverglass-overview/' + area + '-')) {
        held++
        await gate
        return route.fulfill({ status: 503, body: 'No overview' })
      }
    }
    if (url === sandboxOrigin + '/riverglass-tiles/' + blocked && !unblocked) {
      waiting = true
      await gate
      return route.fulfill({ status: 503, body: 'No detail' })
    }
    if (url.startsWith(sandboxOrigin + '/riverglass-walk/')) {
      walkCount++
      assert.equal(route.request().resourceType(), 'fetch')
      if (sealed) errors.push('Unexpected read during seek')
      if (url.includes('/origins-') && denyWalk) {
        markLate()
        await late
        return route.fulfill({ status: 503, body: 'Old day' })
      }
      if (denyWalk) {
        await walkingGate
        return route.fulfill({ status: 503, body: 'Unavailable' })
      }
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
    trip,
  )
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const stats = () => page.evaluate(() => window.metrics.neighborhoods)
  const shot = (name) => page.screenshot({ path: dir + '/' + name + (mobile ? '-390' : '') + '.png' })
  try {
    await page.goto(sandboxOrigin + '/')
    await page.waitForFunction(() => window.metrics?.frames > 4)
    assert.equal((await stats()).loaded, 0)
    assert.equal(overviewReads, 0)
    assert.equal(walkCount, 0, 'saved plan stays lazy')
    await btn('My trip').click()
    await page.waitForFunction(() => window.metrics.walking.requests > 0)
    const first = await page.evaluate(() => window.metrics.frames)
    await page.waitForFunction((start) => window.metrics.frames >= start + 4, first)
    assert.equal(await btn('Follow route').count(), 0)
    unblockWalk()
    await btn('Retry walks').waitFor()
    await btn('Next day').click()
    await Promise.race([
      stale,
      page.waitForTimeout(6000).then(() => {
        throw Error('Second day did not start loading')
      }),
    ])
    await btn('Previous day').click()
    await btn('Retry walks').waitFor()
    denyWalk = false
    await btn('Retry walks').click()
    await btn('Follow route').waitFor()
    releaseLate()
    await page.waitForFunction(() => !document.querySelector('.travel-choices[aria-busy="true"]'))
    const ready = await page.evaluate(() => ({ ...window.metrics.walking }))
    assert.ok(ready.cells <= 8 && ready.legs >= 1)
    assert.ok(ready.bytes < 1800000)
    sealed = true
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
            areas: window.metrics.overview.ready,
          }),
        ),
      )
    })
    assert.equal(seek.frames, 1)
    assert.ok(!seek.ready.includes(key))
    assert.ok(!seek.areas.includes(area))
    assert.ok(Math.hypot(seek.point[0] - end[0], seek.point[1] - end[1]) < 0.4)
    await page.waitForTimeout(300)
    assert.ok(waiting && held > 0)
    await shot('Awaiting-tile')
    unblocked = true
    release()
    await page.waitForFunction(
      () => window.metrics.neighborhoods.failed === 1 && window.metrics.overview.failed === 1,
    )
    await btn('Start').click()
    await page.waitForFunction(
      (k) => window.metrics.neighborhoods.ready.includes(k),
      tileAt(along(leg, 0), neighborhoods.size),
    )
    await shot(mobile ? 'Wicker-Park' : 'Union-Park')
    assert.equal(await btn('Retry walks').count(), 0)
    assert.deepEqual(await page.evaluate(() => window.metrics.walking), ready)
    sealed = false
    await page.reload()
    await page.waitForFunction(() => window.metrics?.frames > 5)
    await btn('Explore map').click()
    const jump = page.getByLabel('Jump to a landmark')
    for (const name of [
      'West Loop',
      'Wicker Park',
      'Chinatown',
      'Lincoln Park',
      'Museum Campus',
      'Pilsen',
      'Old Town',
      'Gold Coast',
    ]) {
      await jump.selectOption(name)
      await page.getByRole('heading', { name, exact: true }).waitFor()
      await page.waitForFunction(() => {
        const n = window.metrics.neighborhoods
        const region = window.metrics.overview
        return (
          n.ready.includes(n.center) &&
          n.loading === 0 &&
          region.loading === 0 &&
          (region.center === '0_0' || region.ready.includes(region.center))
        )
      })
      if (['Museum Campus', 'Chinatown', 'Lincoln Park', 'Wicker Park', 'Pilsen'].includes(name))
        await shot(name.replace(' ', '-') + '-view')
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
    const regions = await page.evaluate(() => window.metrics.overview)
    assert.ok(regions.peak <= (mobile ? 6 : 8) && regions.released > 0 && regions.failed === 0)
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
    unblockWalk()
    releaseLate()
    await page.close()
  }
}
try {
  await check(1380, 900)
  await check(390, 844)
} finally {
  await browser.close()
}
