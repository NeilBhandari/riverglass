import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { serveTile } from './static-tile.mjs'
import { currentKey, tripPrefix, legacyKey } from '../src/trips.ts'
import { reviewRequest } from '../shared/review.ts'
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl'] })
const base = 'http://127.0.0.1:8787'
const html = readFileSync('dist-local/index.html')
const profile = {
  days: 2,
  start: '2028-01-06',
  travelers: 2,
  budget: 200,
  currency: 'USD',
  lodging: false,
  flights: false,
  hotel: 'Already arranged',
  pace: 'Balanced',
  theme: 'cat lovers',
  interests: ['cat lovers'],
  transport: 'Public transit',
  walking: 'Moderate walks',
  notes: 'None',
}
const errors = [],
  requests = []
try {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  })
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(20000)
  await p.route('**/*', async (r) => {
    const u = r.request().url()
    if (u === base + '/') return r.fulfill({ body: html, contentType: 'text/html' })
    if (u === base + '/api/preferences') {
      const body = r.request().postDataJSON()
      if (body.status) return r.fulfill({ json: { providers: ['Groq'] } })
      requests.push(body)
      return r.fulfill({
        json: {
          provider: 'Groq',
          review: { focus: body.flags[0], advice: 'Review your priorities before confirming this day.' },
        },
      })
    }
    if (await serveTile(r, base)) return
    errors.push(u.slice(0, 50))
    return r.abort()
  })
  await p.addInitScript(
    ([key, profile]) => {
      if (!sessionStorage.seeded) {
        localStorage.setItem(key, JSON.stringify(profile))
        sessionStorage.seeded = 'yes'
      }
    },
    [legacyKey, profile],
  )
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const click = (name) => btn(name).click()
  const input = (name) => p.getByLabel(name, { exact: true })
  const plan = () =>
    p.evaluate(
      ([key, pre]) => JSON.parse(localStorage.getItem(pre + localStorage.getItem(key))).plan,
      [currentKey, tripPrefix],
    )
  await p.goto(base)
  await click('My trip')
  await click('Daily schedule')
  await input('Start at').fill('10:00')
  await input('Finish by').fill('09:00')
  assert.ok(await btn('Apply schedule').isDisabled())
  await input('Finish by').fill('19:00')
  await input('Breaks (min)').fill('20')
  await p.getByRole('combobox', { name: 'Finish flexibility' }).selectOption('15')
  await click('Apply schedule')
  await click('Build my itinerary')
  await btn('Follow route').waitFor()
  await click('Save trip')
  const original = await plan()
  assert.deepEqual(original.profile.timing, { start: 600, end: 1140, buffer: 20, flex: 15 })
  await click('Daily schedule')
  await input('Finish by').fill('13:00')
  await p.getByRole('combobox', { name: 'Finish flexibility' }).selectOption('0')
  await click('Apply schedule')
  await btn('Follow route').waitFor()
  await click('Review trip')
  await p.locator('.finding').first().waitFor()
  await click('Check whole trip')
  await p.getByText('2 days checked', { exact: false }).waitFor()
  assert.equal(requests.length, 0)
  await click('Use AI')
  await click('Ask AI to review')
  await p.locator('.coach').waitFor()
  assert.equal(requests.length, 1)
  assert.ok(reviewRequest(requests[0]))
  assert.equal(requests[0].checked.days, 2)
  assert.ok(requests[0].checked.flagged > 0)
  assert.ok(!JSON.stringify(requests[0]).includes('cat lovers'))
  assert.ok(requests[0].flags.includes('overrun'))
  await click('Budget')
  await click('Adjust allowances')
  await input('Other visit').fill('12')
  await click('Save allowances')
  await click('Save trip')
  await p.reload()
  await click('My trip')
  await btn('Follow route').waitFor()
  const restored = await plan()
  assert.equal(restored.allowances.visit, 12)
  assert.equal(restored.days[1].timing.end, 780)
  assert.deepEqual(restored.days[2], original.days[2])
  await click('Next day')
  await btn('Follow route').waitFor()
  assert.ok((await btn('Daily schedule').innerText()).includes('7 PM'))
  assert.ok((await p.locator('.hours-line').allTextContents()).some((s) => s.includes('Fr')))
  await click('Follow route')
  assert.deepEqual(
    await btn('End').evaluate((b) => {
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
            window.metrics.routePoint?.length,
          ]),
        ),
      )
    }),
    [1, 0, 2],
  )
  assert.deepEqual(errors, [])
  console.log(
    'Mobile daily schedule, private review, budget, reload, listed hours and instant route jump passed',
  )
} finally {
  await browser.close()
}
