import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { plan } from './cta-sample.mjs'
import { serveTile } from './static-tile.mjs'
import { sandboxOrigin } from '../shared/stay.ts'

const dir = process.env.RIVERGLASS_QA || 'qa'
mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl'] })
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  reducedMotion: 'no-preference',
})
page.setDefaultTimeout(20000)
const btn = (name) => page.getByRole('button', { name, exact: true })
const shot = (name) => page.screenshot({ path: dir + '/phase20-' + name + '.png' })
const errors = []
page.on('pageerror', (e) => errors.push(e.message.slice(0, 180)))
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text().slice(0, 200))
})
await page.route('**/*', async (r) => {
  const url = r.request().url()
  if (url === sandboxOrigin + '/')
    return r.fulfill({ contentType: 'text/html', body: readFileSync('dist-local/index.html') })
  if (url === sandboxOrigin + '/api/preferences') return r.fulfill({ json: { providers: [] } })
  if (await serveTile(r, sandboxOrigin)) return
  errors.push(url.slice(0, 110))
  return r.abort()
})
await page.addInitScript(
  (p) =>
    localStorage.setItem('riverglass.chicago.brief.v1', JSON.stringify({ version: 2, day: 1, plan: p })),
  plan,
)
const grip = page.locator('.itinerary:not([hidden])>.sheet-grip')
const client = await page.context().newCDPSession(page)
async function resize(by) {
  const box = await grip.boundingBox()
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2
  const touch = (type, delta) =>
    client.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: delta === undefined ? [] : [{ x, y: y + delta, id: 0 }],
    })
  await touch('touchStart', 0)
  await touch('touchMove', by * 0.5)
  await touch('touchMove', by)
  await touch('touchEnd')
}
const cameraHeight = () => page.locator('canvas').evaluate((el) => el.clientHeight)
const ready = () => page.locator('.travel-leg[data-mode="fastest"] .train-plan').first().waitFor()
try {
  await page.goto(sandboxOrigin + '/')
  await page.waitForFunction(() => window.metrics?.frames > 5)
  await btn('My trip').tap()
  await ready()
  const start = await cameraHeight()
  await resize(-150)
  assert.equal(await grip.getAttribute('data-size'), 'large')
  assert.ok((await cameraHeight()) < start - 90)
  await resize(285)
  assert.equal(await grip.getAttribute('data-size'), 'map')
  assert.ok((await cameraHeight()) > start + 90)
  await grip.press('ArrowUp')
  assert.equal(await grip.getAttribute('data-size'), 'split')
  await grip.tap()
  assert.equal(await grip.getAttribute('data-size'), 'large')
  await grip.press('ArrowDown')
  const route = page.locator('.route-player')
  await page.locator('.travel-leg .route-parts button').filter({ hasText: '#90' }).first().tap()
  await page.waitForFunction(() => window.metrics.routePoint.length === 2)
  assert.equal(await route.locator('[aria-current=step]').innerText(), '#90')
  const jump = await route
    .locator('.route-parts button')
    .filter({ hasText: 'Blue' })
    .evaluate((el) => {
      const old = window.metrics.routePoint.slice(),
        frame = window.metrics.frames,
        n = window.metrics.walking.requests
      el.click()
      return new Promise((resolve) =>
        requestAnimationFrame(() =>
          resolve({
            frames: window.metrics.frames - frame,
            requests: window.metrics.walking.requests - n,
            meters: Math.round(Math.hypot(...window.metrics.routePoint.map((v, i) => v - old[i]))),
          }),
        ),
      )
    })
  assert.equal(jump.frames, 1)
  assert.equal(jump.requests, 0)
  assert.ok(jump.meters > 1000)
  await page.waitForTimeout(1100)
  await shot('jump')
  assert.equal(await route.locator('[aria-current=step]').innerText(), 'Blue')
  await btn('Close route preview').tap()
  await btn('Preview day').tap()
  await btn('Pause route').waitFor()
  await page.waitForFunction(() => window.metrics.camera.tilt > 0.37)
  await btn('Playback speed').tap()
  assert.match(await btn('Playback speed').innerText(), /2/)
  await btn('Pause route').tap()
  await resize(137)
  assert.equal(await grip.getAttribute('data-size'), 'map')
  await page.waitForTimeout(400)
  await shot('cinema')
  await grip.press('ArrowUp')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForFunction(() => document.querySelector('.cinema')?.disabled)
  await btn('Close route preview').tap()
  await btn('Next day').tap()
  await ready()
  await btn('Next day').tap()
  await ready()
  await btn('Explain trip').tap()
  const advice = page.locator('.route-advice')
  await advice.waitFor()
  assert.match(await advice.innerText(), /less walking/)
  await resize(-165)
  await advice.scrollIntoViewIfNeeded()
  await shot('explain')
  await advice.getByRole('button', { name: 'Use the shorter walk' }).tap()
  await page.locator('.travel-leg[data-mode=least]').first().waitFor()
  await btn('Undo trip change').tap()
  await ready()
  assert.deepEqual(errors, [])
  console.log(
    'PASS touch sheet, one-frame transfer, cinematic playback and reduced motion, local advice and undo',
    jump,
  )
} catch (e) {
  await shot('error')
  console.log(errors.slice(0, 3), (await page.locator('body').innerText()).slice(0, 540))
  throw e
} finally {
  await browser.close()
}
