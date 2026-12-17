import { pathToFileURL } from 'node:url'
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
  reducedMotion: 'reduce',
})
page.setDefaultTimeout(20000)
const btn = (name) => page.getByRole('button', { name, exact: true })
const shot = (name) => page.screenshot({ path: dir + '/phase21-' + name + '.png' })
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

const ready = () => btn('Review trip').waitFor()
const waitText = (text) => page.getByText(text, { exact: false }).first().waitFor()
const tap = async (name) => btn(name).tap()
try {
  await page.goto(sandboxOrigin + '/')
  await page.waitForFunction(() => window.metrics?.frames > 5)
  await tap('My trip')
  await ready()
  await tap('Review trip')
  await tap('Check whole trip')
  await waitText('3 days checked')
  await page.locator('.check-trip').scrollIntoViewIfNeeded()
  await shot('report')
  await page.locator('.saved-style summary').press('Enter')
  await tap('Save preferences')
  const preferences = () => page.evaluate(() => localStorage.getItem('riverglass.chicago.defaults.v1'))
  assert.equal(JSON.parse(await preferences()).pace, plan.profile.pace)
  assert.ok(!(await preferences()).includes(plan.profile.notes))
  await tap('Forget preferences')
  assert.equal(await preferences(), null)
  await tap('Prepare offline trip')
  const file = page.getByRole('link', { name: 'Download offline trip' })
  await file.waitFor({ timeout: 55000 })
  const [dl] = await Promise.all([page.waitForEvent('download'), file.click()])
  const path = dir + '/trip-sample.html'
  await dl.saveAs(path)
  const html = readFileSync(path, 'utf8')
  assert.ok(!html.includes(plan.profile.notes))
  const local = await browser.newPage({
    viewport: { width: 360, height: 740 },
    isMobile: true,
    hasTouch: true,
    offline: true,
  })
  local.on('pageerror', (e) => errors.push(e.message))
  local.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url())
  })
  await local.goto(pathToFileURL(path).href)
  await local
    .getByRole('button', { name: /#90 Harlem/ })
    .first()
    .tap()
  await local.screenshot({ path: dir + '/phase21-offline.png' })
  await local.getByRole('combobox').selectOption({ index: 2 })
  assert.equal(await local.locator('option:checked').textContent(), 'Day 3')
  assert.ok(await local.evaluate(() => document.body.scrollWidth <= innerWidth))
  await local
    .getByRole('button', { name: /Chinatown/ })
    .first()
    .tap()
  await local.close()
  await tap('Close review')
  await tap('Travel mode')
  const progress = page.getByLabel('Last completed stop')
  await progress.selectOption('1')
  await shot('travel')
  await tap('Prepare offline day')
  await page.getByRole('link', { name: 'Download offline day' }).waitFor()
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  const before = await page.evaluate(() => window.metrics.walking.requests)
  await tap('Follow this leg')
  await page.waitForFunction(() => window.metrics.routePoint.length === 2)
  assert.equal(await page.evaluate(() => window.metrics.walking.requests), before)
  await tap('Close route preview')
  assert.equal(await progress.inputValue(), '1')
  await tap('Running late')
  await page.getByLabel('Minutes behind').fill('20')
  await tap('Preview delay')
  await btn('Apply new plan').waitFor()
  await shot('delay')
  await tap('Apply new plan')
  await tap('Undo trip change')
  await ready()
  await page
    .getByLabel('Quick trip actions')
    .fill('We are running 45 minutes late after stop 1. Will we make our next stop?')
  await tap('Send trip request')
  await btn('Apply new plan').waitFor()
  assert.match(await page.locator('.go-preview').innerText(), /45 min later/)
  const resume = page.getByLabel('Resume after')
  assert.equal(await resume.inputValue(), '1')
  await resume.selectOption('0')
  await waitText('Start at')
  await resume.selectOption('1')
  await waitText('45 min later')
  await tap('Keep original')
  assert.equal(await progress.inputValue(), '1')
  await tap('Skip next stop')
  await tap('Apply new plan')
  await tap('Undo trip change')
  await ready()
  await tap('Next day')
  await ready()
  await tap('Next day')
  await ready()
  await tap('Travel mode')
  await tap('Walk less')
  await page.locator('.go-preview').waitFor()
  await shot('less')
  await btn('Apply new plan').waitFor()
  await tap('Apply new plan')
  await tap('Undo trip change')
  assert.deepEqual(errors, [])
  console.log(
    'PASS routed whole-trip check, offline map with network disabled, progress and jumps, delays, conversational edit, skip, reduced walking and undo',
    html.length,
  )
} catch (e) {
  await shot('error')
  console.log(errors.slice(0, 3), (await page.locator('body').innerText()).slice(0, 610))
  throw e
} finally {
  await browser.close()
}
