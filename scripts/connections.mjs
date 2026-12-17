import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { mkdirSync, readFileSync } from 'node:fs'
import { sandboxOrigin } from '../shared/stay.ts'
import { serveTile } from './static-tile.mjs'
import { pathToFileURL } from 'node:url'

const dir = process.env.RIVERGLASS_QA || 'qa'
mkdirSync(dir, { recursive: true })
const plan = {
  title: "Chicago - Norridge to O'Hare",
  profile: {
    days: 3,
    start: '2027-01-14',
    travelers: 2,
    budget: 'Flexible',
    hotel: 'Already arranged',
    interests: ['Art & museums'],
    walking: 'Flexible',
    transport: 'Public transit',
    routeBy: 'fastest',
    pace: 'Balanced',
    notes:
      'CTA demo for two. Try a transfer at Harlem on day 1, ride back on day 2, then compare priorities on day 3. Check service and entrances before leaving.',
    timing: { start: 540, end: 1260, buffer: 15, flex: 15 },
  },
  stays: [],
  days: {
    1: {
      stops: [
        { id: 'way/1566949140', time: 600, duration: 60 },
        { id: 'station/40890', time: 750, duration: 15 },
      ],
    },
    2: {
      stops: [
        { id: 'station/40890', time: 645, duration: 15 },
        { id: 'way/1566949140', time: 750, duration: 90 },
      ],
    },
    3: {
      stops: [
        { id: 'node/353790529', time: 620, duration: 40 },
        { id: 'node/153480529', time: 750, duration: 90 },
      ],
    },
  },
}

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl'] })
async function check(offline) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(16000)
  const url = offline ? pathToFileURL('dist-city/index.html').href : sandboxOrigin + '/'
  const errors = [],
    requests = []
  const button = (name) => page.getByRole('button', { name, exact: true })
  const leg = page.locator('.travel-leg').first()
  const snap = (name) => page.screenshot({ path: dir + '/connections-' + name + '.png' })
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 140)))
  await page.route('**/*', async (r) => {
    const path = r.request().url()
    if (path === url)
      return offline
        ? r.continue()
        : r.fulfill({ contentType: 'text/html', body: readFileSync('dist-local/index.html') })
    if (!offline) {
      if (path === sandboxOrigin + '/api/preferences') return r.fulfill({ json: { providers: [] } })
      if (path.includes('/riverglass-city/')) requests.push(path)
      if (await serveTile(r, sandboxOrigin)) return
    }
    errors.push(path.slice(0, 100))
    return r.abort()
  })
  await page.addInitScript((p) => {
    const key = 'riverglass.chicago.brief.v1'
    if (!localStorage.getItem(key))
      localStorage.setItem(key, JSON.stringify({ version: 2, day: 1, plan: p }))
  }, plan)
  const ready = async (mode) => {
    await page
      .locator('.travel-leg[data-mode="' + mode + '"] .train-plan')
      .first()
      .waitFor()
    assert.ok(await leg.evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  }
  const ask = async (text) => {
    await page.getByLabel('Quick trip actions').fill(text)
    await button('Send trip request').tap()
    await page.getByText('Update travel preferences', { exact: true }).waitFor()
  }
  try {
    await page.goto(url)
    await page.waitForFunction(() => window.metrics?.frames > 4)
    await button('My trip').tap()
    await ready('fastest')
    assert.match(await leg.innerText(), /38 min bus \+ train/)
    assert.match(await leg.innerText(), /2 min transfer walk/)
    assert.ok(!requests.some((p) => /\/(?:road|walk|foot|entrances)-/.test(p)))
    await leg.locator('.ride').first().scrollIntoViewIfNeeded()
    if (!offline) await snap('airport')
    await leg.locator('button.walk-leg').tap()
    await page.waitForFunction(() => window.metrics.routePoint.length === 2)
    const picker = page.getByLabel('Jump to a transit stop')
    const result = await picker.evaluate((el) => {
      const before = window.metrics.walking.requests,
        frame = window.metrics.frames,
        start = window.metrics.routePoint.slice()
      el.value = Array.from(el.options).find((o) => o.text.includes('Transfer')).value
      el.dispatchEvent(new Event('change', { bubbles: true }))
      return new Promise((resolve) =>
        requestAnimationFrame(() =>
          resolve({
            frames: window.metrics.frames - frame,
            requests: window.metrics.walking.requests - before,
            meters: Math.round(Math.hypot(...window.metrics.routePoint.map((n, i) => n - start[i]))),
          }),
        ),
      )
    })
    assert.equal(result.frames, 1)
    assert.equal(result.requests, 0)
    assert.ok(result.meters > 1000)
    if (!offline) await snap('jump')
    await button('Close route preview').tap()
    await button('Next day').tap()
    await ready('fastest')
    assert.match(await leg.innerText(), /Blue Line[\s\S]+#90 Harlem/)
    await button('Next day').tap()
    await ready('fastest')
    assert.match(await leg.innerText(), /35 min train/)
    const before = await page.evaluate(() => window.metrics.walking.requests)
    await leg.locator('.cta-title').tap()
    const choices = page.getByLabel('CTA priority')
    await choices.selectOption('least')
    assert.match(await leg.locator('.cta-result').innerText(), /10 min walking/)
    await choices.selectOption('cheapest')
    assert.match(await leg.locator('.cta-result').innerText(), /50 min/)
    assert.match(await leg.locator('.cta-result').innerText(), /Save \$0\.25 .*15 min longer/)
    await leg.locator('.cta-result').scrollIntoViewIfNeeded()
    if (!offline) await snap('rank')
    await button('Use this route').tap()
    await ready('cheapest')
    assert.equal(await page.evaluate(() => window.metrics.walking.requests), before)
    await button('Undo trip change').tap()
    await ready('fastest')
    await button('Budget').tap()
    await button('Check CTA fares').tap()
    await page.getByText(/Pay as you go would cost/).waitFor()
    const panel = page.locator('.plan-box').filter({ hasText: 'CTA fares & passes' }).first()
    assert.match(await panel.innerText(), /\$19\.50/)
    // The Blue to Red change uses the mapped street walk between two Jackson station IDs.
    assert.match(await panel.innerText(), /3 free transfers/)
    await panel.scrollIntoViewIfNeeded()
    if (!offline) await snap('budget')
    await button('Itinerary').tap()
    await ask('Avoid driving and keep walking under 12 minutes')
    assert.match(await page.locator('.edit-diff').innerText(), /12 min walking/)
    await button('Apply change').tap()
    await ready('fastest')
    assert.match(await leg.innerText(), /50 min bus \+ train/)
    await button('Daily schedule').tap()
    await button('Trip default').tap()
    await page.locator('summary').filter({ hasText: 'CTA routes' }).tap()
    await page.getByLabel(/Walk per leg/).fill('2')
    assert.ok(await page.getByLabel('Avoid driving').isChecked())
    await button('Apply schedule').tap()
    await page.getByText(/No CTA option found within 2 min/).waitFor()
    await button('Undo trip change').tap()
    await ready('fastest')
    await page.setViewportSize({ width: 844, height: 390 })
    await leg.scrollIntoViewIfNeeded()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
    assert.deepEqual(errors, [])
    if (offline) assert.equal(requests.length, 0)
    console.log(
      offline ? 'offline' : 'hosted',
      result,
      'fare forecast, priorities, edit, limits and undo passed',
    )
  } catch (error) {
    console.log(errors.slice(0, 3), (await page.locator('body').innerText()).slice(-950))
    await snap('error')
    throw error
  } finally {
    await page.close()
  }
}
try {
  await check(false)
  await check(true)
} finally {
  await browser.close()
}
