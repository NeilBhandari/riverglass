import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { serveTile } from './static-tile.mjs'
import { createPlan } from '../src/itinerary.ts'
import { currentKey, tripPrefix, legacyKey } from '../src/trips.ts'
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-webgl'],
})
const html = readFileSync('dist-local/index.html')
const base = 'http://127.0.0.1:8787'
const errors = []
const fixture = createPlan({
  days: 5,
  start: 'Flexible',
  travelers: 2,
  budget: 555,
  currency: 'USD',
  lodging: true,
  flights: false,
  interests: ['Architecture', 'Food'],
  pace: 'Balanced',
  transport: 'Walk',
  walking: 'Moderate walks',
  hotel: 'Split my stay',
  notes: 'Private note',
})
fixture.title = 'My private weekend'
const saved = (p) =>
  p.evaluate(
    ([key, prefix]) => JSON.parse(localStorage.getItem(prefix + localStorage.getItem(key))),
    [currentKey, tripPrefix],
  )
const count = (p) =>
  p.evaluate(
    (prefix) => Object.keys(localStorage).filter((k) => k.startsWith(prefix)).length,
    tripPrefix,
  )
const btn = (p, name) => p.getByRole('button', { name, exact: true })
async function open(width, url = base, seed = false) {
  const p = await browser.newPage({
    viewport: { width, height: 844 },
    deviceScaleFactor: width < 500 ? 2 : 1,
    isMobile: width < 500,
    hasTouch: width < 500,
    reducedMotion: 'reduce',
    permissions: ['clipboard-write', 'clipboard-read'],
  })
  p.setDefaultTimeout(15000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/*', async (r) => {
    const u = r.request().url()
    if (u === base + '/') return r.fulfill({ contentType: 'text/html', body: html })
    if (u === base + '/api/preferences') return r.fulfill({ json: { providers: [] } })
    if (await serveTile(r, base)) return
    errors.push('Unexpected request ' + u.slice(0, 80))
    return r.abort()
  })
  if (seed)
    await p.addInitScript(
      ([key, plan]) => {
        if (!sessionStorage.seeded) {
          sessionStorage.seeded = 'yes'
          localStorage.setItem(key, JSON.stringify({ version: 2, plan, day: 1 }))
        }
      },
      [legacyKey, fixture],
    )
  await p.goto(url)
  await p.waitForFunction(() => window.metrics?.frames >= 4)
  return p
}
try {
  for (const width of [1280, 390]) {
    const p = await open(width, base, true)
    const click = (name) => btn(p, name).click()
    await click('My trip')
    await btn(p, 'Follow route').waitFor()
    const first = await saved(p)
    assert.equal(first.plan.title, fixture.title)
    assert.equal(first.plan.stays.length, 2)
    await click('My trips')
    await click('Options for ' + fixture.title)
    await click('Duplicate')
    await click('My trips')
    assert.equal(await count(p), 2)
    await click('Options for ' + fixture.title + ' (copy)')
    await click('Rename')
    await p.getByLabel('Trip name', { exact: true }).fill('River days')
    await click('Save name')
    await click('Trip name and day')
    await p.getByLabel('Trip name', { exact: true }).fill('Chicago by rail')
    await click('Go to day 1')
    await p.reload()
    await p.waitForFunction(() => window.metrics?.frames >= 3)
    assert.equal((await saved(p)).title, 'Chicago by rail')
    await click('My trip')
    await click('My trips')
    await click('Options for Chicago by rail')
    const [dl] = await Promise.all([p.waitForEvent('download'), click('Export backup')])
    const contents = readFileSync(await dl.path())
    assert.equal(JSON.parse(contents).trip.profile.notes, 'Private note')
    await p.emulateMedia({ media: 'print' })
    assert.ok(await p.locator('.rg-paper').isVisible())
    assert.ok(!(await p.locator('canvas').isVisible()))
    assert.ok((await p.pdf()).length > 10000)
    await p.emulateMedia({ media: 'screen' })
    await click('Share itinerary')
    await click('Copy link')
    await p.getByText(/Link copied/).waitFor()
    const link = await p.evaluate(() => navigator.clipboard.readText())
    assert.ok(link.startsWith(base + '/#trip=1.'))
    const [shared] = await Promise.all([p.waitForEvent('download'), click('Download share file')])
    const limited = readFileSync(await shared.path(), 'utf8')
    assert.ok(!/Chicago by rail|Private note|555|Split my stay/.test(limited))
    const other = await open(width, link)
    assert.equal(await count(other), 0)
    await btn(other, 'Save as new trip').click()
    assert.equal((await saved(other)).title, 'Shared Chicago trip')
    assert.equal(new URL(other.url()).hash, '')
    await btn(other, 'Follow route').waitFor()
    await other.close()
    await click('Go back')
    await click('Go back')
    const file = p.locator('input[type=file]')
    await file.setInputFiles({
      name: 'bad.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{"trip":{}}'),
    })
    await p.getByText(/Choose a valid Riverglass/).waitFor()
    assert.equal(await count(p), 2)
    await file.setInputFiles({ name: 'trip.json', mimeType: 'application/json', buffer: contents })
    await click('Save as new trip')
    assert.equal(await count(p), 3)
    assert.deepEqual((await saved(p)).plan, {
      ...JSON.parse(contents).trip.plan,
      title: 'Chicago by rail (2)',
    })
    await click('My trips')
    await click('Options for ' + fixture.title)
    await click('Delete trip')
    await click('Confirm delete')
    assert.equal(await count(p), 2)
    await click('New trip')
    await click('Weekend for two')
    await p.waitForTimeout(650)
    assert.equal(await count(p), 3)
    await p.reload()
    await click('Resume trip')
    await click('My trips')
    await btn(p, 'Open Chicago by rail').first().click()
    await btn(p, 'Follow route').waitFor()
    await click('Follow route')
    const seek = await btn(p, 'End').evaluate((b) => {
      const {
        frames,
        walking: { requests },
      } = window.metrics
      b.click()
      return new Promise((done) =>
        requestAnimationFrame(() =>
          done([
            window.metrics.frames - frames,
            window.metrics.walking.requests - requests,
            window.metrics.routePoint.length,
          ]),
        ),
      )
    })
    assert.deepEqual(seek, [1, 0, 2])
    if (width === 1280) {
      const blocked = await open(1100)
      await blocked.evaluate(() => {
        Storage.prototype.setItem = () => {
          throw new DOMException('Storage full', 'QuotaExceededError')
        }
      })
      await btn(blocked, 'Plan my trip').click()
      await btn(blocked, 'Weekend for two').click()
      await blocked.getByText(/Couldn’t save on this device/).waitFor()
      await btn(blocked, 'My trips').click()
      await btn(blocked, 'Options for My Chicago trip').click()
      const [rescue] = await Promise.all([
        blocked.waitForEvent('download'),
        btn(blocked, 'Export backup').click(),
      ])
      assert.equal(JSON.parse(readFileSync(await rescue.path(), 'utf8')).trip.profile.travelers, 2)
      await blocked.close()
    }
    assert.deepEqual(errors, [])
    console.log(
      'Library, migration, autosave, private backup, PDF, sharing, import, deletion and next-frame jump passed',
      width,
    )
    await p.close()
  }
} finally {
  await browser.close()
}
