import { chromium } from 'playwright-core'
import { readFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { plan as sample } from './cta-sample.mjs'
import { serveTile } from './static-tile.mjs'
import { siteOrigin, sitePath, siteEndpoint } from '../shared/origin.ts'
import { currentKey, tripPrefix } from '../src/trips.ts'
const dir = process.env.RIVERGLASS_QA || 'qa'
mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl'] })
const plan = {
  ...sample,
  title: 'Chicago with a rain plan',
  profile: { ...sample.profile, start: '2027-01-12', notes: 'None' },
  days: {
    1: {
      stops: [
        { id: 'way/23888253', duration: 60 },
        { id: 'node/318274065', time: 1110, duration: 75, locked: true },
      ],
    },
    2: { stops: [{ id: 'way/150407241', time: 900, duration: 45, locked: true }] },
    3: sample.days[3],
  },
}
const phrase =
  "We're running 45 minutes late, my daughter is getting tired, and it's starting to rain. Find somewhere indoors nearby, keep our dinner reservation, and move anything we miss to tomorrow."
const firstClause = 'We lost 45 minutes. Get us under a roof.'
const lastClause = 'Give the things we cannot get around to a spot on day 2'
const semantic = firstClause + ' ' + lastClause
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  reducedMotion: 'reduce',
  permissions: ['geolocation'],
  geolocation: { latitude: 41.9553377, longitude: -87.809068, accuracy: 10 },
})
page.setDefaultTimeout(20000)
const btn = (name) => page.getByRole('button', { name, exact: true }).first()
const tap = (name) => btn(name).tap()
const shot = (name) => page.screenshot({ path: dir + '/phase24-' + name + '.png' })
const errors = [],
  calls = []
const saved = () =>
  page.evaluate(
    ([key, prefix]) => JSON.parse(localStorage.getItem(prefix + localStorage.getItem(key))).plan,
    [currentKey, tripPrefix],
  )
page.on('pageerror', (e) => errors.push(e.message))
const fit = () =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <= innerWidth + 1 &&
      document.querySelector('.trip-scroll').scrollWidth <=
        document.querySelector('.trip-scroll').clientWidth + 1,
  )
try {
  await page.clock.setFixedTime(new Date('2027-01-14T16:30:00Z'))
  await page.addInitScript((p) => {
    Object.defineProperty(navigator, 'deviceMemory', { get: () => 2 })
    localStorage.setItem('riverglass.chicago.brief.v1', JSON.stringify({ version: 2, day: 1, plan: p }))
  }, plan)
  await page.route('**/*', async (r) => {
    const url = r.request().url()
    if (url === siteOrigin + sitePath)
      return r.fulfill({ contentType: 'text/html', body: readFileSync('dist-domain/riverglass.html') })
    if (url === siteOrigin + siteEndpoint) {
      const body = r.request().postDataJSON()
      if (body.status) return r.fulfill({ json: { providers: ['Cloudflare'] } })
      calls.push(body)
      if (body.edit && body.text === semantic)
        return r.fulfill({
          json: {
            provider: 'Cloudflare',
            changes: [
              {
                action: 'indoors',
                quote: firstClause,
                target: 'under a roof',
                day: '',
                time: '',
                to: '',
                value: '45 minutes',
              },
              {
                action: 'defer',
                quote: lastClause,
                target: 'the things we cannot get around to',
                day: '',
                time: '',
                to: 'day 2',
                value: '',
              },
            ],
          },
        })
      if (body.ctaAlerts)
        return r.fulfill({
          json: {
            asOf: '2027-01-14T10:28:00',
            status: { Blue: 'Delays' },
            notices: [
              {
                id: '14',
                title: 'Blue Line delay',
                text: 'Check before boarding.',
                lines: ['Blue'],
                stations: [],
                system: false,
                severity: 4,
              },
            ],
          },
        })
      return r.fulfill({ status: 400 })
    }
    if (await serveTile(r, siteOrigin)) return
    errors.push(url.slice(0, 60))
    return r.abort()
  })
  await page.goto(siteOrigin + sitePath)
  await page.waitForFunction(() => window.metrics?.frames > 4)
  await tap('My trip')
  await btn('Review trip').waitFor()
  const chat = async () => {
    await page.getByLabel('Quick trip actions').fill(phrase)
    await tap('Send trip request')
    await btn('Keep original').waitFor()
    const report = await page.locator('.optimize-trip').innerText()
    assert.match(report, /Move Millennium Park to day 2/)
    assert.match(report, /6:30 PM/)
    assert.ok(await fit())
  }
  await chat()
  const reads = () => page.evaluate(() => window.metrics.walking.requests)
  const before = await reads()
  await tap('Day 2')
  await tap('Jump to day 2 route')
  await page.waitForFunction(() => window.metrics.routePoint?.length === 2)
  assert.equal(await reads(), before)
  await tap('Close route preview')
  await tap('Day 1')
  await shot('compare')
  await tap('Keep original')
  await tap('Save trip')
  assert.deepEqual((await saved()).days, plan.days)
  await chat()
  await tap('Apply changes')
  await tap('Save trip')
  const updated = await saved()
  assert.deepEqual(updated.days[3], plan.days[3])
  assert.ok(updated.days[2].stops.some((s) => s.id === plan.days[1].stops[0].id))
  assert.equal(updated.days[1].stops[1].time, 1110)
  await tap('Undo trip change')
  await tap('Save trip')
  assert.deepEqual((await saved()).days, plan.days)
  await tap('Use AI')
  await page.getByLabel('Quick trip actions').fill(semantic)
  await tap('Send trip request')
  await btn('Apply changes').waitFor()
  assert.match(await page.locator('.optimize-trip').innerText(), /Move Millennium Park to day 2/)
  assert.deepEqual(calls.splice(0), [{ edit: true, text: semantic }])
  await tap('Keep original')
  await tap('AI on')
  await tap('Next day')
  await page.locator('.day-heading').filter({ hasText: 'Day 2' }).waitFor()
  await tap('Next day')
  await page.locator('.train-plan').first().waitFor({ state: 'attached' })
  await tap('Travel mode')
  await tap('Watch remaining CTA rides')
  const watch = page.locator('.day-watch')
  await watch.locator('summary').first().tap()
  assert.deepEqual(calls, [{ ctaAlerts: true }])
  assert.ok(await fit())
  await shot('watch')
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await watch.getByText(/Paused/).waitFor()
  await page.evaluate(() => {
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await watch.locator('summary').first().tap()
  assert.deepEqual(calls, [{ ctaAlerts: true }])
  await tap('Preview without Blue Line')
  await btn('Apply changes').waitFor()
  assert.match(await page.locator('.optimize-trip').innerText(), /#72 North/)
  await tap('Keep original')
  await page.getByLabel('Last completed stop').selectOption('1')
  await page.getByText('Location & reminders', { exact: true }).tap()
  await tap('Use my location')
  await btn('Check from this place').waitFor()
  await tap('Check from this place')
  await page
    .getByText('For this connection only. Your itinerary is unchanged.', { exact: true })
    .waitFor()
  await page.context().setGeolocation(null)
  await page
    .getByText(/Waiting for a better location signal|Location unavailable/)
    .first()
    .waitFor()
  assert.equal(await btn('Check from this place').count(), 0)
  if (await btn('Stop location').count()) await tap('Stop location')
  assert.equal(await btn('Check from this place').count(), 0)
  await tap('Watch remaining CTA rides')
  await btn('Stop CTA watch').waitFor()
  await watch.locator('summary').first().waitFor()
  await tap('Stop CTA watch')
  assert.equal(await watch.locator('summary').count(), 0)
  assert.deepEqual(calls, [{ ctaAlerts: true }, { ctaAlerts: true }])
  assert.deepEqual(errors, [])
  console.log(
    'PASS mobile two-day preview, cancel, save, undo, upcoming CTA watch, later-leg reroute and private location recovery',
  )
} catch (e) {
  await shot('error')
  console.log((await page.locator('body').innerText()).slice(-1050), errors.slice(0, 2))
  throw e
} finally {
  await browser.close()
}
