import { chromium } from 'playwright-core'
import { readFileSync, mkdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { serveTile } from './static-tile.mjs'
import { createPlan, setDay } from '../src/itinerary.ts'
import { strict as assert } from 'node:assert'

// The default view looks down the river. During a small orbit the patch
// below the bridge stays on water, even as individual highlights move.
async function checkRiver(page, width) {
  const x = width / 2
  await page.mouse.move(x, 500)
  await page.mouse.down()
  const start = await page.evaluate(() => window.metrics.camera.theta)
  await page.mouse.move(x + 24, 500)
  const sample = await page.evaluate(async () => {
    const canvas = document.querySelector('canvas')
    const { width: w, height: h } = canvas
    const ctx = new OffscreenCanvas(24, 16).getContext('2d', { willReadFrequently: true })
    let minBlue = Infinity
    for (let frame = 0; frame < 24; frame++) {
      await new Promise(requestAnimationFrame)
      ctx.drawImage(canvas, w / 2 + h * 0.05, h * 0.79, h * 0.075, h * 0.042, 0, 0, 24, 16)
      const { data } = ctx.getImageData(0, 0, 24, 16)
      let blue = 0
      for (let i = 0; i < data.length; i += 4) blue += data[i + 2] - data[i]
      minBlue = Math.min(minBlue, blue / (data.length / 4))
    }
    return { theta: window.metrics.camera.theta, minBlue }
  })
  await page.mouse.up()
  assert.ok(Math.abs(start - sample.theta) > 0.01, 'skyline camera did not orbit')
  // Water measures ~105 more blue than red. A ground flash measures ~-9.
  assert.ok(sample.minBlue > 40, `ground covered the river at width ${width}: ${sample.minBlue}`)
}

const html = readFileSync('dist-local/index.html')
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
  ['way/137060274', 'station/40890'].map((id) => ({ id, duration: 45 })),
)
plan.stays = []
console.log('gzip', gzipSync(html).length)
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl'] })
try {
  for (const width of [390, 1300]) {
    const base = 'http://127.0.0.1:8787'
    const page = await browser.newPage({
      viewport: { width, height: 844 },
      isMobile: width === 390,
      hasTouch: width === 390,
      deviceScaleFactor: width === 390 ? 2 : 1,
      reducedMotion: 'reduce',
    })
    page.setDefaultTimeout(25000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 140)))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 140))
    })
    let release
    const gate = new Promise((ok) => (release = ok))
    const files = []
    await page.route('**/*', async (r) => {
      const url = r.request().url()
      if (url === base + '/') return r.fulfill({ contentType: 'text/html', body: html })
      if (url.includes('/api/preferences')) return r.fulfill({ json: { providers: [] } })
      if (url.includes('riverglass-city/')) {
        files.push(url.split('/').at(-1))
        if (url.includes('map--19_-8-')) await gate
      }
      if (await serveTile(r, base)) return
      errors.push('bad ' + url.slice(0, 95))
      return r.abort()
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
    const shot = (name) =>
      page.screenshot({ path: dir + '/' + name + '-' + width + '.png', scale: 'css' })
    try {
      await page.goto(base)
      await page.waitForFunction(() => window.metrics?.frames > 3)
      assert.equal(files.length, 0)
      await btn('My trip').click()
      await btn('Follow route').waitFor()
      await page.waitForTimeout(500)
      console.log((await page.locator('.travel-leg').first().innerText()).slice(0, 260))
      console.log(
        await page.evaluate(() => [
          window.metrics.walking,
          window.metrics.camera,
          window.metrics.triangles,
        ]),
      )
      assert.match(await page.locator('.travel-leg').first().innerText(), /Blue Line/)
      assert.ok(await page.evaluate(() => window.metrics.walking.bytes < 900000))
      assert.ok(!files.some((f) => f.startsWith('foot-') || f.startsWith('motor-')))
      await shot('Long')
      await btn('Follow route').click()
      await page.waitForFunction(() => window.metrics.routePoint.length === 2)
      const before = await page.evaluate(() => window.metrics.walking.requests)
      const seek = await btn('End').evaluate((b) => {
        const start = window.metrics.frames
        b.click()
        return new Promise((ok) =>
          requestAnimationFrame(() =>
            ok([
              window.metrics.frames - start,
              window.metrics.routePoint,
              window.metrics.citywide.ready,
              window.metrics.camera.x,
            ]),
          ),
        )
      })
      console.log('seek', seek)
      assert.equal(seek[0], 1)
      assert.ok(seek[1][0] < -22000)
      assert.ok(!seek[2].includes('-19_-8'))
      release()
      await page.waitForFunction(
        () => window.metrics.citywide.ready.includes('-19_-8') && !window.metrics.citywide.loading,
      )
      assert.equal(await page.evaluate(() => window.metrics.walking.requests), before)
      assert.ok(await page.evaluate(() => window.metrics.citywide.failed === 0))
      console.log('loads', files.length, files.slice(0, 6))
      await shot('Blue')
      await page.reload()
      await page.waitForFunction(() => window.metrics?.frames > 3)
      await checkRiver(page, width)
      await btn('Explore map').click()
      const menu = page.getByRole('combobox', { name: /Jump to a landmark/ })
      assert.ok((await menu.locator('option').count()) >= 77)
      for (const label of [
        'Hyde Park',
        'Hegewisch',
        'Austin',
        'Norridge',
        'Rogers Park',
        'Wrigleyville',
      ]) {
        const before = await page.evaluate(() => window.metrics.citywide.loaded)
        await menu.selectOption({ label })
        await page.waitForFunction((n) => {
          const c = window.metrics.citywide
          return c.loaded > n && c.ready.includes(c.center) && !c.loading
        }, before)
        const c = await page.evaluate(() => window.metrics.citywide)
        if (label === 'Norridge') {
          assert.equal(c.center, '-14_-7')
          assert.ok(await page.getByRole('heading', { name: 'Norridge', exact: true }).isVisible())
        }
        assert.ok(c.peak <= (width === 390 ? 6 : 8) && c.failed === 0)
        await shot(label)
      }
      console.log(width, 'checked jumps from the Far South Side to the North Side')
      assert.deepEqual(errors, [])
    } finally {
      release()
      console.log('errors', errors.slice(0, 2))
      await page.close()
    }
  }
} finally {
  await browser.close()
}
