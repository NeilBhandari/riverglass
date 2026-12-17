import { serveTile } from './static-tile.mjs'
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { makeWorker } from '../worker/index.ts'
import { askPath } from '../shared/profile.ts'
import { sandboxOrigin } from '../shared/stay.ts'
const offline = pathToFileURL('dist/index.html').href
const local = readFileSync('dist-local/index.html', 'utf8')
const shipped = readFileSync('dist/index.html', 'utf8')
for (const html of [local, shipped]) {
  for (const secret of ['api.groq.com', 'api.cloudflare.com', 'GROQ_API_KEY', 'CF_AI_TOKEN'])
    assert.ok(!html.includes(secret), secret)
}
assert.ok(!shipped.includes(askPath))
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl'] })
const errors = []
const wait = async (p) => p.waitForFunction(() => window.metrics?.frames > 4)
const button = (p, name) => p.getByRole('button', { name, exact: true })
const click = (p, name) => button(p, name).click()
const ask = async (p, text) => {
  await p.getByLabel('Message trip planner').fill(text)
  await click(p, 'Send message')
}
const dir = process.env.RIVERGLASS_QA || 'qa'
const shot = (p, n) => p.screenshot({ path: dir + '/' + n + '.png' })
const planner = (p) => p.locator('.planner')
const example =
  "Plan a romantic three-day Chicago trip for two people with an $800 budget excluding flights. We'd like an architecture cruise, interesting restaurants, a downtown hotel and some activities that aren't overly touristy."
async function prepare(width, height, remote = false) {
  const p = await browser.newPage({
    viewport: { width, height },
    reducedMotion: 'reduce',
    isMobile: width < 901,
    hasTouch: width < 901,
  })
  p.setDefaultTimeout(18000)
  p.on('pageerror', (err) => errors.push(err.message))
  if (!remote) {
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url())
    })
    await p.goto(offline)
    await wait(p)
  }
  return p
}
async function verify(p) {
  assert.ok(await planner(p).isVisible())
  const visible = await p.evaluate(() => {
    const canvas = document.querySelector('canvas'),
      panel = document.querySelector('.planner')
    const r = panel.getBoundingClientRect()
    const c = canvas.getBoundingClientRect()
    return (
      r.left >= 0 &&
      r.right <= innerWidth + 1 &&
      r.bottom <= innerHeight + 1 &&
      panel.scrollWidth <= panel.clientWidth + 1 &&
      document.elementFromPoint(c.width * 0.68, c.height * 0.48) === canvas
    )
  })
  assert.ok(visible)
}
mkdirSync(dir, { recursive: true })
try {
  const p = await prepare(1440, 900)
  await click(p, 'Plan my trip')
  await verify(p)
  await shot(p, 'Planner-start')
  await ask(p, example)
  await p.getByText('When do you want to arrive?').waitFor()
  await click(p, 'Sunset')
  await click(p, 'Next viewpoint')
  await shot(p, 'Planner')
  await click(p, 'Dates are flexible')
  await click(p, 'Include hotel')
  await click(p, 'Relaxed')
  await click(p, 'Explore map')
  await click(p, 'Zoom out')
  await click(p, 'Night')
  await verify(p)
  await shot(p, 'Planner-map')
  await click(p, 'Minimize planner')
  await click(p, 'Resume trip')
  await click(p, 'Transit + some walking')
  await click(p, 'That’s everything')
  await p.locator('.brief').waitFor()
  assert.match(await p.locator('.brief').innerText(), /800 USD/)
  await click(p, 'Edit Total')
  await ask(p, '$950')
  assert.match(await p.locator('.brief').innerText(), /950 USD/)
  await click(p, 'Undo answer')
  assert.match(await p.locator('.brief').innerText(), /800 USD/)
  await click(p, 'Day')
  await shot(p, 'Trip-brief')
  await click(p, 'Save on device')
  assert.ok(!(await p.evaluate(() => JSON.stringify(localStorage))).includes('Plan a romantic'))
  await click(p, 'Hotels')
  await p.getByRole('heading', { name: 'Chicago hotels' }).waitFor()
  await p.reload()
  await wait(p)
  await click(p, 'My trip')
  await click(p, 'Start over')
  await click(p, 'Clear trip')
  assert.equal(await p.evaluate(() => localStorage.getItem('riverglass.chicago.brief.v1')), null)
  await p.close()
  console.log('Desktop trip, editing, persistence and map passed')
  for (const [width, height] of [
    [390, 844],
    [360, 640],
  ]) {
    const mobile = await prepare(width, height)
    await click(mobile, 'Plan my trip')
    await verify(mobile)
    await shot(mobile, 'Planner-' + width)
    await click(mobile, 'Weekend for two')
    await click(mobile, 'Dates are flexible')
    await click(mobile, 'Flexible')
    await click(mobile, 'Architecture')
    await click(mobile, 'Food')
    await click(mobile, 'Continue (2)')
    await click(mobile, 'Night')
    await click(mobile, 'Next viewpoint')
    await shot(mobile, 'Chat-' + width)
    await click(mobile, 'Balanced')
    await click(mobile, 'Long walks')
    await click(mobile, 'Boutique')
    await ask(mobile, 'Vegan and step-free routes.')
    assert.match(await mobile.locator('.brief').innerText(), /step-free/)
    await click(mobile, 'Explore map')
    await mobile.getByRole('button', { name: 'Zoom out' }).click()
    await verify(mobile)
    await shot(mobile, 'Brief-' + width)
    await mobile.close()
    console.log('Passed', width)
  }
  // Every case starts with Use AI, including a network outage.
  for (const [text, code, result, expected] of [
    ['I want a trip for cat lovers', 503, { error: 'unavailable' }, 'Tree House Cat Café'],
    [
      'Plan a trip for space nerds',
      200,
      {
        provider: 'Groq',
        change: { theme: 'space nerds', interests: ['space nerds'], searches: ['planetarium'] },
      },
      'Adler Planetarium',
    ],
    ['Something unusual', 200, { provider: 'Cloudflare', change: {}, clarify: true }, 'narrow it down'],
  ]) {
    const page = await prepare(390, 844, true)
    await page.route('**/*', async (route) => {
      const r = route.request()
      if (await serveTile(route, sandboxOrigin)) return
      if (r.url() === sandboxOrigin + '/')
        return route.fulfill({ contentType: 'text/html', body: local })
      if (r.url() === sandboxOrigin + askPath)
        return r.postDataJSON().status
          ? route.fulfill({ json: { providers: ['Groq', 'Cloudflare'] } })
          : route.fulfill({ status: code, json: result })
      errors.push(r.url().slice(0, 80))
      return route.abort()
    })
    await page.goto(sandboxOrigin)
    await wait(page)
    await click(page, 'Plan my trip')
    await click(page, 'Use AI')
    await ask(page, text)
    await page.locator('.current-question').filter({ hasText: expected }).waitFor()
    assert.equal(await page.getByText(/not sure I understood/).count(), 0)
    if (text.includes('cat lovers')) {
      await shot(page, 'Cat-trip-idea')
      for (const step of [
        '2 days',
        'Dates are flexible',
        '2 travelers',
        'Flexible',
        'Balanced',
        'Transit + some walking',
        'Flexible',
        'That’s everything',
        'Build my itinerary',
      ])
        await click(page, step)
      await button(page, 'Follow route').waitFor()
      const days = [await page.getByLabel('Chicago itinerary', { exact: true }).innerText()]
      await click(page, 'Next day')
      await button(page, 'Follow route').waitFor()
      days.push(await page.getByLabel('Chicago itinerary', { exact: true }).innerText())
      assert.ok(
        days.some((s) => s.includes('Tree House')) && days.some((s) => s.includes('The Catcade')),
      )
      assert.ok(days.every((s) => !s.includes('verified matches for cat lovers')))
      assert.ok(days.some((s) => s.includes('ScratchPad Chicago') && s.includes('11 min walk')))
      await click(page, 'Follow route')
      await page.getByLabel('Jump along route').first().waitFor()
    }
    if (result.clarify) {
      await click(page, 'History')
      await click(page, 'Continue (1)')
      await button(page, '2 days').waitFor()
    }
    await page.close()
  }
  console.log('Open-ended themes, clarification and offline fallback passed')
  const app = await prepare(1280, 780, true)
  let n = 0,
    now = 0
  const worker = makeWorker(
    async () => {
      n++
      if (n === 1) return new Response(null, { status: 429 })
      if (n > 2) throw Error('offline')
      return Response.json({
        choices: [
          { message: { content: JSON.stringify({ fields: [{ name: 'travelers', value: '3' }] }) } },
        ],
      })
    },
    () => now,
  )
  await app.route('**/*', async (route) => {
    const r = route.request()
    if (await serveTile(route, sandboxOrigin)) return
    if (r.url() === sandboxOrigin + '/') return route.fulfill({ contentType: 'text/html', body: local })
    if (r.url() !== sandboxOrigin + askPath) {
      errors.push(r.url())
      return route.abort()
    }
    now += 7000
    const res = await worker.fetch(
      new Request(r.url(), { method: r.method(), headers: r.headers(), body: r.postData() }),
      {
        AI_FREE_ONLY: 'true',
        GROQ_API_KEY: 'only-fixture',
        CF_AI_ACCOUNT_ID: 'a'.repeat(32),
        CF_AI_TOKEN: 'only-fixture',
      },
    )
    return route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() })
  })
  await app.goto(sandboxOrigin)
  await wait(app)
  await click(app, 'Plan my trip')
  await click(app, 'Use AI')
  await ask(app, 'Me plus my two best friends')
  await app.getByText('Cloudflare', { exact: true }).waitFor()
  assert.equal(n, 2)
  await ask(app, 'Make it three days')
  await app.getByText(/AI unavailable/).waitFor()
  assert.equal(n, 3)
  await click(app, 'Dates are flexible')
  await ask(app, 'My budget is $500 and I need wheelchair access')
  assert.equal(n, 3)
  await click(app, 'Review trip')
  assert.match(await app.locator('.brief').innerText(), /3 travelers/)
  assert.deepEqual(errors, [])
  console.log('Simulated browser-provider fallback and local privacy checks passed')
} finally {
  await browser.close()
}
