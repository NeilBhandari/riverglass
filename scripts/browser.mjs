import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { strict as assert } from 'node:assert'
import { mkdirSync, writeFileSync, statSync, readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl'] })
const errors = []
const url = process.env.APP_URL || pathToFileURL('dist/index.html').href
const qa = process.env.RIVERGLASS_QA || 'qa'
mkdirSync(qa, { recursive: true })
async function setup(width, height, options = {}) {
  const page = await browser.newPage({ viewport: { width, height }, ...options })
  page.setDefaultTimeout(16000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('request', (r) => {
    if (r.url().startsWith('http') && !r.url().startsWith(url))
      errors.push('Unexpected network request ' + r.url())
  })
  await page.goto(url)
  await page.waitForFunction(() => window.metrics?.frames > 6)
  return page
}
const shot = (p, file) => p.screenshot({ path: qa + '/' + file + '.png' })
const button = (p, name) => p.getByRole('button', { name, exact: true })
const click = (p, name) => button(p, name).click()
const wait = (p, ms = 1250) => p.waitForTimeout(ms)
const info = (p) =>
  p.evaluate(() => ({ ...window.metrics, usedHeap: performance.memory?.usedJSHeapSize }))
try {
  const page = await setup(1440, 900)
  await wait(page, 2000)
  await shot(page, 'Skyline')
  const skyline = await info(page)
  assert.equal(await page.locator('.marker').count(), 0)
  assert.equal(await page.locator('output').innerText(), '12:00 PM')
  await click(page, 'Sunset')
  await wait(page, 1450)
  assert.equal(await page.locator('output').innerText(), '6:00 PM')
  await shot(page, 'Sunset')
  await click(page, 'Night')
  await wait(page, 1450)
  assert.equal(await page.locator('output').innerText(), '10:00 PM')
  await shot(page, 'After-dark')
  await page.getByRole('slider').press('ArrowLeft')
  assert.equal(await page.locator('output').innerText(), '9:55 PM')
  await click(page, 'Next viewpoint')
  await wait(page, 1780)
  assert.match(await page.locator('.sky-caption').innerText(), /Across downtown/)
  await shot(page, 'Across')
  await click(page, 'Next viewpoint')
  await click(page, 'Day')
  await wait(page, 1800)
  await shot(page, 'East')
  await click(page, 'Next viewpoint')
  await wait(page, 1810)
  assert.match(await page.locator('.sky-caption').innerText(), /Millennium Park/)
  await click(page, 'Next viewpoint')
  await wait(page, 1810)
  assert.match(await page.locator('.sky-caption').innerText(), /Willis Tower/)
  await click(page, 'Next viewpoint')
  await wait(page, 1810)
  assert.match(await page.locator('.sky-caption').innerText(), /West along/)
  await click(page, 'Explore map')
  await wait(page, 1550)
  await shot(page, 'Chicago')
  const graphics = await page.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2')
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
  })
  const metrics = await info(page)
  const bytes = statSync('dist/index.html').size
  const gzip = gzipSync(readFileSync('dist/index.html')).length
  console.log(graphics, metrics)
  assert.ok(metrics.calls < 120 && bytes < 20000000)
  // Sample a clear patch above the rooftops, away from labels and map buttons.
  const skyPixel = async () => {
    const png = await page.screenshot({ clip: { x: 854, y: 90, width: 120, height: 70 } })
    return page.evaluate(async (base64) => {
      const image = await createImageBitmap(
        new Blob([Uint8Array.from(atob(base64), (s) => s.charCodeAt(0))], { type: 'image/png' }),
      )
      const ctx = new OffscreenCanvas(1, 1).getContext('2d')
      ctx.drawImage(image, 0, 0, 1, 1)
      return Array.from(ctx.getImageData(0, 0, 1, 1).data)
    }, png.toString('base64'))
  }
  assert.equal(await page.locator('.marker:visible').count(), 4)
  for (let i = 0; i < 4; i++) {
    await click(page, 'Zoom out')
    await wait(page, 410)
  }
  await shot(page, 'Map-wide')
  assert.equal(await page.locator('.marker:visible').count(), 4)
  const day = await skyPixel()
  console.log('Day sky', day)
  assert.ok(day[2] > day[0] + 65)
  await click(page, 'Sunset')
  await wait(page, 1400)
  await shot(page, 'Map-sunset')
  const dusk = await skyPixel()
  console.log('Sunset sky', dusk)
  assert.ok(dusk[0] > day[0] + 25)
  await click(page, 'Night')
  await wait(page, 1400)
  await shot(page, 'Map-night')
  const night = await skyPixel()
  assert.ok(night[2] < day[2] * 0.55)
  console.log('Wide map sky', day, dusk, night)
  await click(page, 'Day')
  await click(page, 'Reset view')
  await wait(page, 1450)
  const ids = ['way/124873919', 'way/147399567', 'relation/17460539', 'way/150407241']
  for (let i = 0; i < ids.length; i++) {
    const [x, y] = metrics.markers[i]
    await page.mouse.click(x, y + 7)
    await page.locator('.detail a[href$="' + ids[i] + '"]').waitFor()
    if (i === 2) {
      await wait(page)
      await shot(page, 'Selection')
    }
    await click(page, 'Reset view')
    await wait(page)
  }
  console.log('Raycasting passed')
  await click(page, 'Save Chicago Theatre')
  await page.reload()
  await click(page, 'Explore map')
  await click(page, 'Saved')
  assert.equal(await page.locator('.row').count(), 1)
  await click(page, 'Unsave Chicago Theatre')
  await click(page, 'Hotels')
  assert.equal(await page.locator('.row').count(), 151)
  await wait(page, 400)
  await shot(page, 'Hotels')
  const hotelOverlap = await page.evaluate(() => {
    const boxes = [...document.querySelectorAll('.marker:not([hidden])')].map((e) =>
      e.getBoundingClientRect(),
    )
    return boxes.some((b, i) =>
      boxes
        .slice(i + 1)
        .some((o) => o.left < b.right && b.left < o.right && o.top < b.bottom && b.top < o.bottom),
    )
  })
  assert.equal(hotelOverlap, false)
  await page.getByRole('textbox').fill('Hyatt Regency')
  await page.locator('.item').first().click()
  assert.match(await page.locator('.detail').innerText(), /availability/)
  await click(page, 'Reset view')
  await click(page, 'Night')
  await wait(page)
  await shot(page, 'Night')
  await click(page, 'Day')
  await click(page, 'Map settings')
  await click(page, 'Place labels')
  assert.equal(await page.locator('.marker').count(), 0)
  await click(page, 'Place labels')
  await click(page, 'High quality')
  await click(page, 'High quality')
  await click(page, 'Map settings')
  await click(page, 'About and controls')
  const download = page.waitForEvent('download')
  await click(page, 'Download map and route data · ODbL')
  const file = await download
  const data = JSON.parse(readFileSync(await file.path(), 'utf8'))
  assert.equal(data.city.buildings.length, 1318)
  await click(page, 'Close information')
  await click(page, 'Collapse guide')
  const original = (await info(page)).markers
  await click(page, 'Zoom in')
  await wait(page, 430)
  assert.notDeepEqual((await info(page)).markers, original)
  await click(page, 'Zoom out')
  await wait(page, 430)
  await page.mouse.move(600, 430)
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(720, 430, { steps: 12 })
  await page.mouse.up({ button: 'right' })
  await wait(page, 400)
  assert.ok(Math.abs((await info(page)).markers[0][0] - original[0][0]) > 25)
  await click(page, 'Face north')
  await wait(page)
  const beforePan = (await info(page)).markers
  await page.mouse.move(650, 380)
  await page.mouse.down()
  await page.mouse.move(760, 430, { steps: 10 })
  await page.mouse.up()
  await wait(page, 460)
  assert.notDeepEqual((await info(page)).markers, beforePan)
  await click(page, 'Open guide')
  await click(page, 'Reset view')
  await wait(page)
  await click(page, 'Preview walk')
  await wait(page, 2300)
  await click(page, 'Pause')
  const paused = await page.locator('progress').getAttribute('value')
  await wait(page, 500)
  assert.equal(await page.locator('progress').getAttribute('value'), paused)
  await click(page, 'Next stop')
  await page.getByRole('heading', { name: 'London Guarantee Building' }).waitFor()
  await shot(page, 'Preview')
  await click(page, 'Previous stop')
  await click(page, 'Resume')
  await button(page, 'Replay').waitFor({ timeout: 31000 })
  await page.getByRole('heading', { name: 'Tribune Tower' }).waitFor()
  await click(page, 'Replay')
  await click(page, 'Exit preview')
  await page.getByRole('heading', { name: 'Riverfront icons' }).waitFor()
  await page.close()
  for (const [width, height] of [
    [390, 844],
    [1280, 720],
    [768, 1024],
    [360, 640],
  ]) {
    const mobile = width <= 900
    const p = await setup(width, height, { hasTouch: mobile, isMobile: mobile, reducedMotion: 'reduce' })
    await wait(p, 380)
    await shot(p, 'Start-' + width)
    await click(p, 'Night')
    assert.equal(await p.locator('output').innerText(), '10:00 PM')
    assert.ok(
      await p.evaluate(() => {
        const boxes = [
          ...document.querySelectorAll('.sky-name,.sky-actions,.sky-caption,.sky-views,.timebar'),
        ].map((e) => e.getBoundingClientRect())
        return boxes.every(
          (a, i) =>
            a.x >= 0 &&
            a.right <= innerWidth &&
            boxes
              .slice(i + 1)
              .every(
                (b) => a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom,
              ),
        )
      }),
    )
    await click(p, 'Previous viewpoint')
    await click(p, 'Reset skyline view')
    await click(p, 'Day')
    await click(p, 'Explore map')
    await click(p, 'Skyline')
    await click(p, 'Explore map')
    await wait(p, 380)
    await shot(p, 'Screen-' + width)
    const stats = await info(p)
    console.log(width, stats.markers)
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (mobile) {
      assert.equal(await p.locator('.marker:visible').count(), 4)
      assert.ok(
        await p.evaluate(() =>
          [...document.querySelectorAll('.marker')].every((el) => {
            const r = el.getBoundingClientRect()
            return r.top > 53 && r.bottom <= document.querySelector('.panel').getBoundingClientRect().top
          }),
        ),
      )
      await click(p, 'Zoom out')
      await click(p, 'Zoom out')
      await click(p, 'Sunset')
      await wait(p, 230)
      await shot(p, 'Map-sunset-' + width)
      await click(p, 'Day')
      await click(p, 'Reset view')
      await click(p, 'Expand guide')
      await shot(p, 'Expanded-' + width)
      await p.locator('.item').first().click()
      await p.locator('.detail').waitFor()
      await shot(p, 'Mobile-detail-' + width)
      await click(p, 'Back to explore')
      await click(p, 'Preview walk')
      await click(p, 'Next stop')
      await click(p, 'Exit preview')
    }
    await p.close()
  }
  assert.deepEqual(errors, [])
  writeFileSync(
    qa + '/measurements.json',
    JSON.stringify(
      { browser: browser.version(), graphics, viewport: [1440, 900], bytes, gzip, skyline, ...metrics },
      null,
      2,
    ),
  )
  console.log('Browser suite passed')
} finally {
  console.log('Errors', errors)
  await browser.close()
}
