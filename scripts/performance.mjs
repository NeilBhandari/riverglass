// Exercise an actual streaming response. A page with an early loading
// message in the source but behind a blocking resource must fail here.
import { strict as assert } from 'node:assert'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright-core'
import { serveTile } from './static-tile.mjs'
import { walkAssets } from './walk-assets.mjs'
import { walkEngine } from '../src/walkEngine.ts'
import { walkingLeg } from '../src/pedestrian.ts'

const html = readFileSync('dist-local/index.html')
const bytes = gzipSync(html).length
assert.ok(bytes < 1650000, 'Opening HTML exceeds the compressed budget')
const initial = 128 * 1024
assert.ok(
  html.indexOf('id="opening"') < initial && html.indexOf('<script') > html.indexOf('id="opening"'),
)
let release
const gate = new Promise((resolve) => {
  release = resolve
})
const server = createServer(async (req, res) => {
  if (req.url !== '/') {
    res.writeHead(404)
    res.end()
    return
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
  res.write(html.subarray(0, initial))
  await gate
  res.end(html.subarray(initial))
})
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl'] })
try {
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  const base = 'http://127.0.0.1:' + server.address().port
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  })
  const errors = [],
    requests = []
  page.setDefaultTimeout(16000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', async (r) => {
    const url = r.request().url()
    if (url === base + '/') return r.continue()
    if (url === base + '/api/preferences') return r.fulfill({ json: { providers: [] } })
    requests.push(url)
    if (await serveTile(r, base)) return
    errors.push(url)
    return r.abort()
  })
  await page.goto(base + '/', { waitUntil: 'commit' })
  await page.locator('#opening span').waitFor()
  assert.equal(await page.evaluate(() => !!window.metrics), false)
  assert.deepEqual(requests, [])
  console.log('Opening visible before the rest of the page arrived.', bytes, 'gzip bytes')
  release()
  await page.waitForFunction(() => window.metrics?.frames >= 4)
  assert.deepEqual(requests, [])
  await page.getByRole('button', { name: 'Explore map', exact: true }).click()
  await page.waitForFunction(
    () => [...document.querySelectorAll('.rows img')].filter((img) => img.naturalWidth > 0).length === 4,
  )
  assert.equal(requests.filter((u) => u.endsWith('.jpg')).length, 4)
  assert.deepEqual(errors, [])
  console.log('No startup tile or photo reads. Four deferred photos decoded after Explore map.')
} finally {
  release()
  await browser.close()
  server.close()
}

const { files, index } = walkAssets()
for (const [label, a, b] of [
  ['Wicker Park to Chinatown', 'node/353790529', 'node/153480529'],
  ['United Center to Adler Planetarium', 'way/205221993', 'way/24825591'],
  ['Lincoln Park Zoo to Navy Pier', 'relation/5328430', 'way/24800238'],
  ['National Museum of Mexican Art to Shedd Aquarium', 'way/202372249', 'relation/17430414'],
]) {
  let reads = 0,
    bytes = 0,
    active = 0,
    peak = 0
  const w = walkEngine(index, async (f) => {
    const payload = files.get(f)
    reads++
    bytes += payload.length
    peak = Math.max(peak, ++active)
    await new Promise((r) => setTimeout(r, 40))
    active--
    return payload
  })
  const before = performance.now()
  const leg = await w.route([a, b], new AbortController().signal)
  const ms = Math.round(performance.now() - before)
  assert.deepEqual(leg, walkingLeg(a, b))
  assert.ok(peak <= 3 && reads <= 16 && bytes < 400000)
  console.log(label, leg.meters, 'm', reads, 'reads', bytes, 'bytes', ms, 'ms at 40 ms/read')
}
