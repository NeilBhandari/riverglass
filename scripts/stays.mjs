import { serveTile } from './static-tile.mjs'
// Browser-only fixtures. No requests leave Playwright, and no test prices ship in the UI.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { makeWorker } from '../worker/index.ts'
import citywide from '../src/data/citywide.json' with { type: 'json' }
import { hotels } from '../src/discovery.ts'
import { ratesPath, sandboxOrigin, after } from '../shared/stay.ts'
const regionalHotels = [...citywide.places, ...citywide.nearby].filter((p) => p[2] === 'hotel')
const total = new Set([...hotels.map((hotel) => hotel.id), ...regionalHotels.map(([id]) => id)]).size
const site = readFileSync('dist-local/index.html', 'utf8')
const publicSite = readFileSync('dist/index.html', 'utf8')
assert.ok(!publicSite.includes(ratesPath))
for (const html of [site, publicSite]) {
  assert.ok(!html.includes('api.liteapi.travel'))
  assert.ok(!html.includes('LITEAPI_SANDBOX_KEY'))
}
const records = [hotels[3], hotels[1]].map(({ name, point }, i) => ({
  name,
  id: 'mock-' + i,
  longitude: point[0],
  latitude: point[1],
}))
const data = records.map(({ id }, i) => ({
  hotelId: id,
  roomTypes: [{ offerRetailRate: { amount: (i + 1) * 100, currency: 'USD' } }],
}))
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl'] })
try {
  for (const [width, height] of [
    [1366, 840],
    [360, 740],
  ]) {
    const p = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block' })
    p.setDefaultTimeout(8000)
    let now = 0
    let mode = 'ok'
    const seen = [],
      bad = []
    p.on('pageerror', (e) => bad.push(e.message))
    const worker = makeWorker(
      async (_url, init) => {
        seen.push(JSON.parse(init.body))
        if (mode === 'limit') return new Response(null, { status: 429 })
        return Response.json(mode === 'empty' ? { data: [] } : { data, hotels: records })
      },
      () => now,
    )
    await p.route('**/*', async (route) => {
      const req = route.request()
      if (await serveTile(route, sandboxOrigin)) return
      if (req.url() === sandboxOrigin + '/')
        return route.fulfill({ body: site, contentType: 'text/html; charset=utf-8' })
      if (req.url() !== sandboxOrigin + ratesPath) {
        bad.push('external request')
        return route.abort()
      }
      now += 61000
      const response = await worker.fetch(
        new Request(req.url(), { method: req.method(), headers: req.headers(), body: req.postData() }),
        { LITEAPI_SANDBOX_KEY: 'sand_' + crypto.randomUUID() },
      )
      return route.fulfill({
        body: await response.text(),
        status: response.status,
        contentType: 'application/json',
      })
    })
    await p.goto(sandboxOrigin + '/')
    const click = (name) => p.getByRole('button', { name, exact: true }).click()
    await click('Explore map')
    await click('Hotels')
    const first = () => p.locator('.item b').first().innerText()
    const origin = p.getByLabel('Distance from')
    const note = p.locator('.stay-note')
    await origin.selectOption('0')
    assert.notEqual(await first(), hotels[0].name)
    await origin.selectOption('1')
    assert.equal(await first(), hotels[0].name)
    await p.getByLabel('Adults').selectOption('3')
    assert.equal(seen.length, 0)
    await click('Check test rates')
    await p.locator('.price').first().waitFor()
    assert.equal(await first(), records[0].name)
    assert.deepEqual(seen[0].occupancies, [{ adults: 3 }])
    assert.equal(await p.locator('.price').count(), 2)
    assert.match(await note.innerText(), /2 hotels matched/)
    assert.match(await p.locator('.price').first().innerText(), /100.00.*test total/)
    assert.equal(await p.locator('.row').count(), total)
    assert.equal(await p.locator('.scroll').evaluate((e) => e.scrollWidth - e.clientWidth), 0)
    await p.locator('.item').first().click()
    assert.match(await p.locator('.quote').innerText(), /3 adults/)
    assert.match(await p.locator('.quote').innerText(), /test total/)
    await click('Back to hotels')
    await click('Nearest first')
    assert.equal(await first(), hotels[0].name)
    const out = p.getByLabel('Check-out')
    await out.fill(after(await out.inputValue(), 1))
    assert.equal(await p.locator('.price').count(), 0)
    assert.equal(seen.length, 1)
    mode = 'empty'
    await click('Check test rates')
    await p.getByText(/No test rates matched/).waitFor()
    mode = 'limit'
    await click('Check test rates')
    await p.getByText(/paused searches/).waitFor()
    assert.equal(seen.length, 3)
    assert.equal(await p.locator('.row').count(), total)
    assert.deepEqual(await p.evaluate(() => Object.keys(localStorage)), [])
    assert.deepEqual(bad, [])
    await p.close()
    console.log(
      width,
      'passed local hotel matching, selection, sorting, input changes, empty results and throttling',
    )
  }
} finally {
  await browser.close()
}
