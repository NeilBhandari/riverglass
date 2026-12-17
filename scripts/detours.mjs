import { chromium } from 'playwright-core'
import { readFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { plan } from './cta-sample.mjs'
import { serveTile } from './static-tile.mjs'
import { siteOrigin, sitePath, siteEndpoint } from '../shared/origin.ts'
import { currentKey, tripPrefix } from '../src/trips.ts'

const dir = process.env.RIVERGLASS_QA || 'qa'
mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl'] })
const seed = {
  ...plan,
  title: 'Wicker Park to Chinatown',
  profile: { ...plan.profile, notes: 'None' },
  days: {
    1: {
      stops: [
        { id: 'node/353790529', time: 620, duration: 40 },
        { id: 'node/153480529', time: 810, locked: true, duration: 75 },
      ],
    },
    2: plan.days[1],
  },
}
const request =
  "We're 30 minutes late after stop 1. Avoid the Blue Line, skip something if necessary, but keep stop 2."
const pageURL = siteOrigin + sitePath
async function test(width, height) {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
    permissions: [],
  })
  page.setDefaultTimeout(22000)
  const btn = (name) => page.getByRole('button', { name, exact: true }).first()
  const tap = (name) => btn(name).tap()
  const pixels = () => page.locator('canvas').evaluate((c) => c.width * c.height)
  const requests = () => page.evaluate(() => window.metrics.walking.requests)
  const shot = (name) => page.screenshot({ path: dir + '/phase23-' + width + '-' + name + '.png' })
  const errors = [],
    calls = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', async (r) => {
    const url = r.request().url()
    if (url === pageURL)
      return r.fulfill({ contentType: 'text/html', body: readFileSync('dist-domain/riverglass.html') })
    if (url === siteOrigin + siteEndpoint) {
      const body = r.request().postDataJSON()
      if (body.status) return r.fulfill({ json: { providers: ['Cloudflare'] } })
      calls.push(body)
      if (body.ctaAlerts)
        return r.fulfill({
          json: {
            asOf: '2026-12-17T10:12:30',
            status: { Blue: 'Delays', Red: 'Normal' },
            notices: [
              {
                id: '11',
                lines: ['Blue'],
                stations: ['Damen'],
                severity: 4,
                title: 'Test disruption',
                text: 'Check service before boarding.',
              },
            ],
          },
        })
      if (body.edit)
        return r.fulfill({
          json: {
            provider: 'Cloudflare',
            intent: { action: 'reroute', day: '', target: 'Damen', value: '', time: '', to: '' },
          },
        })
      return r.fulfill({ status: 400 })
    }
    if (await serveTile(r, siteOrigin)) return
    errors.push(url.slice(0, 90))
    return r.abort()
  })
  await page.addInitScript((p) => {
    Object.defineProperty(navigator, 'deviceMemory', { get: () => 4 })
    const key = 'riverglass.chicago.brief.v1'
    if (!localStorage.getItem(key))
      localStorage.setItem(key, JSON.stringify({ version: 2, day: 1, plan: p }))
  }, seed)
  const open = async () => {
    await page.waitForFunction(() => window.metrics?.frames > 5)
    await tap('My trip')
    await page.locator('.train-plan .alert-check').first().waitFor({ state: 'attached' })
  }
  const chat = async (text) => {
    await page.getByLabel('Quick trip actions').fill(text)
    await tap('Send trip request')
    await btn('Keep original').waitFor()
    return page.locator('.optimize-trip').innerText()
  }
  const fit = () =>
    page.evaluate(() => {
      const p = document.querySelector('.trip-scroll')
      return p.scrollWidth <= p.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1
    })
  try {
    await page.goto(pageURL)
    await open()
    assert.ok((await pixels()) <= 440000)
    await tap('Travel mode')
    const progress = page.getByLabel('Last completed stop')
    await progress.selectOption('1')
    assert.deepEqual(calls, [])
    await tap('Check CTA alerts')
    await page.getByText('Test disruption').waitFor()
    await tap('Find a detour')
    const picker = page.locator('.detour-picker')
    assert.match(await picker.innerText(), /Notice/)
    await picker.getByRole('checkbox', { name: /Blue Line/ }).check()
    assert.ok(await fit())
    await tap('Preview detour')
    await btn('Apply changes').waitFor()
    const panel = page.locator('.optimize-trip')
    assert.match(await panel.innerText(), /#72 North/)
    assert.ok(await fit())
    await shot('detour')
    await tap('Show original')
    await tap('Show detour')
    const before = await requests()
    await tap('Jump to detour')
    await page.waitForFunction(() => window.metrics.routePoint.length === 2)
    await tap('Close-up route view')
    await page.waitForFunction(() => window.metrics.camera.range < 280)
    const slider = page.getByLabel('Jump along route')
    for (const key of ['End', 'Home', 'End', 'Home', 'End']) await slider.press(key)
    assert.ok(await fit())
    assert.equal(await requests(), before)
    await shot('jump')
    await tap('Close route preview')
    await tap('Keep original')
    assert.equal(await progress.inputValue(), '1')
    await tap('Back to itinerary')
    const answer = await chat(request)
    assert.match(answer, /70 min to spare/)
    assert.match(answer, /12:20 PM/)
    assert.deepEqual(calls, [{ ctaAlerts: true }])
    await tap('Apply changes')
    await page.locator('.active-detour').waitFor()
    await tap('Save trip')
    const saved = await page.evaluate(
      ([key, prefix]) => JSON.parse(localStorage.getItem(prefix + localStorage.getItem(key))).plan,
      [currentKey, tripPrefix],
    )
    assert.deepEqual(saved.days[2], seed.days[2])
    assert.equal(saved.days[1].stops[1].time, 810)
    assert.deepEqual(Object.values(saved.days[1].detours), [['line:Blue']])
    await page.reload()
    await open()
    await tap('Clear detour')
    await tap('Undo trip change')
    await page.locator('.active-detour').waitFor()
    await tap('Clear detour')
    await page.locator('.train-plan').first().waitFor({ state: 'attached' })
    await tap('Use AI')
    const semantic = 'Can we bypass Damen on the way there?'
    const rerouted = await chat(semantic)
    assert.match(rerouted, /Avoid Damen station/)
    assert.match(rerouted, /Cloudflare/)
    assert.deepEqual(calls, [{ ctaAlerts: true }, { edit: true, text: semantic }])
    await tap('Keep original')
    await tap('AI on')
    await tap('Next day')
    await page.locator('.train-plan').first().waitFor({ state: 'attached' })
    const issue = await chat('Avoid the Blue Line')
    assert.match(issue, /No matching route/)
    assert.equal(await btn('Apply changes').count(), 0)
    assert.deepEqual(errors, [])
    console.log(
      width,
      height,
      'detours, appointment, progress, model, persistence, cancellation and cached jumps passed',
    )
  } catch (e) {
    await shot('error')
    console.log((await page.locator('body').innerText()).slice(0, 780), errors.slice(0, 2))
    throw e
  } finally {
    await page.close()
  }
}
try {
  await test(390, 844)
  await test(844, 390)
} finally {
  await browser.close()
}
