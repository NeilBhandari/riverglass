import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { serveTile } from './static-tile.mjs'
import { currentKey, tripPrefix, legacyKey } from '../src/trips.ts'
import { areaNames } from '../shared/areas.ts'
import { interpret } from '../src/preferences.ts'
import { installGuide, within, serves, summary, typeOf } from '../src/guide.ts'
import { getItem } from '../src/discovery.ts'
import city from '../src/data/citywide.json' with { type: 'json' }
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl'] })
const base = 'http://127.0.0.1:8787'
const html = readFileSync('dist-local/index.html')
const extra = new Map(
  [...city.places, ...city.nearby].map(([id, name, kind, x, y]) => [
    id,
    { id, name, kind, point: [x, y] },
  ]),
)
const item = (s) => extra.get(s.id) ?? getItem(s.id)
installGuide(readFileSync('public/riverglass-city/' + city.guide))
const plan = (p) =>
  p.evaluate(
    ([key, prefix]) => JSON.parse(localStorage.getItem(prefix + localStorage.getItem(key)))?.plan,
    [currentKey, tripPrefix],
  )
const errors = []
const dir = process.env.RIVERGLASS_QA || 'qa'
mkdirSync(dir, { recursive: true })
try {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  })
  p.setDefaultTimeout(20000)
  p.on('pageerror', (e) => errors.push(e.message))
  let metadata = 0
  await p.route('**/*', async (r) => {
    const u = r.request().url()
    if (u === base + '/') return r.fulfill({ contentType: 'text/html', body: html })
    if (u === base + '/api/preferences') return r.fulfill({ json: { providers: [] } })
    if (u.endsWith('/' + city.guide)) metadata++
    if (await serveTile(r, base)) return
    errors.push(u.slice(0, 60))
    return r.abort()
  })
  const request = 'Three days for two adults, with Mexican food in Pilsen and jazz.'
  const profile = {
    start: 'Flexible',
    budget: 'Flexible',
    pace: 'Balanced',
    transport: 'Walk',
    walking: 'Moderate walks',
    hotel: 'Flexible',
    notes: 'None',
    ...interpret(request, 'intro').change,
  }
  assert.ok(
    profile.interests.includes('Pilsen') &&
      profile.interests.includes('Jazz') &&
      profile.interests.includes('Mexican'),
  )
  await p.addInitScript(
    ([key, profile]) => {
      if (!sessionStorage.seeded) {
        localStorage.setItem(key, JSON.stringify(profile))
        sessionStorage.seeded = 'yes'
      }
    },
    [legacyKey, profile],
  )
  const button = (name) => p.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  await p.goto(base)
  await p.waitForFunction(() => window.metrics?.frames > 4)
  assert.equal(metadata, 0)
  await click('Explore map')
  await click('Hotels')
  const area = p.getByLabel('Distance from')
  assert.equal(await area.locator('option').count(), areaNames.length + 4)
  await area.selectOption('Norridge')
  await p.locator('.row').filter({ hasText: 'LP Motel' }).first().waitFor()
  await area.selectOption('Hyde Park')
  await p
    .locator('.row')
    .first()
    .getByText(/Hyde Park/)
    .waitFor()
  await click('Guide')
  const feature = p.getByLabel('Listed features')
  await p.getByLabel('Cuisine').selectOption('ethiopian')
  await feature.selectOption('Outdoor seating')
  await p.locator('.row').filter({ hasText: 'Demera Ethiopian Restaurant' }).first().waitFor()
  await click('Clear filters')
  await click('Sights')
  await p.getByLabel('Guide area').selectOption('Norridge')
  await p
    .locator('.row')
    .filter({ hasText: /Harlem.Irving Plaza/ })
    .first()
    .waitFor()
  await p.locator('.row').filter({ hasText: 'Iron Ball Park' }).first().waitFor()
  await p.getByLabel('Guide area').selectOption('Burnside')
  await feature.selectOption('Playground')
  await p.locator('.row').filter({ hasText: 'Burnside Park' }).locator('.item').click()
  await p.locator('.venue-tags').getByText('Basketball').waitFor()
  assert.match(
    await p.locator('.venue-source a').getAttribute('href'),
    /chicagoparkdistrict\.com\/node\/571/,
  )
  await p.screenshot({ path: dir + '/Burnside-390.png' })
  await click('Back to guide')
  await p.getByLabel('Guide area').selectOption('Pilsen')
  await feature.selectOption('Murals')
  await p.locator('.row').filter({ hasText: 'Alley Wall Project' }).first().waitFor()
  await p.screenshot({ path: dir + '/Murals-390.png' })
  await click('Food')
  await p.locator('.row').first().waitFor()
  assert.ok((await p.locator('.row').count()) <= 48)
  await click('Experiences')
  await p.getByLabel('Guide area').selectOption('Loop')
  // The expanded bar directory places some music venues beyond page 1.
  await p.getByLabel('Listed features').selectOption('Live music')
  await p.locator('.row').filter({ hasText: 'Jazz Showcase' }).first().waitFor()
  assert.equal(metadata, 1)
  await click('My trip')
  await click('Build my itinerary')
  await button('Follow route').waitFor()
  await click('Save trip')
  const before = await plan(p)
  for (const day of Object.values(before.days)) {
    const items = day.stops.map(item)
    console.log(items.map((i) => i.name + ' (' + summary(i) + ')').join(' | '))
    assert.equal(items.length, 4)
    assert.equal(typeOf(items.at(-1)), 'jazz')
    assert.ok(day.stops.at(-1).time >= 1080)
    assert.ok(items.some((i) => within(i, 'Pilsen') && serves(i, 'mexican')))
  }
  await p
    .getByLabel('Quick trip actions')
    .fill('Replace lunch on day 2 with a Mexican restaurant in Pilsen')
  await click('Send trip request')
  const options = p.locator('.edit-options button')
  await options.first().waitFor()
  console.log('Choices', await options.count(), await options.first().innerText())
  await options.first().click()
  await click('Apply change')
  await click('Save trip')
  const after = await plan(p)
  assert.deepEqual(after.days[1], before.days[1])
  assert.deepEqual(after.days[3], before.days[3])
  assert.deepEqual(after.stays, before.stays)
  const changed = after.days[2].stops.filter((s, i) => s.id !== before.days[2].stops[i].id)
  assert.equal(changed.length, 1)
  assert.ok(within(item(changed[0]), 'Pilsen') && serves(item(changed[0]), 'mexican'))
  await click('Stays')
  await click('Add another hotel')
  await p.getByLabel('Hotel area', { exact: true }).selectOption('Hyde Park')
  await p
    .locator('.finder .pick-line')
    .first()
    .getByText(/Hyde Park/)
    .waitFor()
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0)
  const family = {
    ...profile,
    days: 1,
    travelers: 3,
    hotel: 'Already arranged',
    ...interpret('A relaxed family museum day with an aquarium and pizza', 'intro').change,
  }
  // Reset the test fixture only after the first page has flushed its autosave.
  await p.addInitScript(
    ([key, legacy, profile, prefix]) => {
      if (sessionStorage.familyDone) return
      sessionStorage.familyDone = 'yes'
      localStorage.removeItem(prefix + localStorage.getItem(key))
      localStorage.removeItem(key)
      localStorage.setItem(legacy, JSON.stringify(profile))
    },
    [currentKey, legacyKey, family, tripPrefix],
  )
  await p.reload()
  await click('My trip')
  await click('Build my itinerary')
  await button('Follow route').waitFor()
  await click('Save trip')
  const stops = (await plan(p)).days[1].stops.map(item)
  console.log(
    'Family day',
    stops.map((i) => i.name),
  )
  assert.equal(stops.length, 3)
  assert.ok(stops.some((i) => typeOf(i) === 'aquarium'))
  assert.ok(stops.some((i) => typeOf(i) === 'museum' || /museum/i.test(i.name)))
  assert.ok(stops.some((i) => serves(i, 'pizza')))
  // A fresh mock profile exercises more than one request for the same person.
  const group = {
    ...family,
    days: 3,
    start: '2027-05-04',
    interests: ['Family fun'],
    wishes: [
      { who: 'daughter', theme: 'murals in Pilsen', when: 1 },
      { who: 'daughter', theme: 'libraries' },
      { who: 'son', theme: 'boxing' },
      { who: 'friend', theme: 'dragons on unicycles' },
    ],
  }
  await p.addInitScript(
    ([key, legacy, profile, prefix]) => {
      localStorage.removeItem(prefix + localStorage.getItem(key))
      localStorage.removeItem(key)
      localStorage.setItem(legacy, JSON.stringify(profile))
    },
    [currentKey, legacyKey, group, tripPrefix],
  )
  await p.reload()
  await click('My trip')
  await click('Build my itinerary')
  await button('Follow route').waitFor()
  await click('Save trip')
  const original = await plan(p)
  assert.equal(original.profile.days, 3)
  if ((await button('Explain trip').getAttribute('aria-expanded')) !== 'true')
    await click('Explain trip')
  const interests = p.locator('.interest-toggle')
  await interests.nth(3).waitFor()
  assert.match(await interests.first().innerText(), /Day 1/i)
  assert.match(await interests.nth(3).innerText(), /No visit scheduled/i)
  await interests.nth(3).click()
  await p
    .locator('.interest-choices')
    .getByText(/couldn’t match/)
    .waitFor()
  await interests.first().click()
  const optionsForFirst = p.locator('.interest-choices .story-stop')
  await optionsForFirst.first().waitFor()
  await optionsForFirst.first().scrollIntoViewIfNeeded()
  await p.screenshot({ path: dir + '/Interests-390.png' })
  await optionsForFirst.first().click()
  const save = button('Add to day 1')
  await save.waitFor()
  assert.deepEqual((await plan(p)).days, original.days)
  await save.click()
  await click('Save trip')
  const extended = await plan(p)
  assert.equal(extended.days[1].stops.length, original.days[1].stops.length + 1)
  assert.deepEqual(extended.days[2], original.days[2])
  assert.deepEqual(extended.days[3], original.days[3])
  assert.ok(extended.days[1].stops.some((s) => s.id?.startsWith('poi/mural/')))
  await button('Follow route').waitFor()
  await click('Follow route')
  const seek = await button('End').evaluate((b) => {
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
  })
  assert.deepEqual(seek, [1, 0, 2])
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0)
  assert.deepEqual(errors, [])
  console.log(
    'Mobile guide, citywide stays, group recommendations, edit and one-frame mural route jump passed',
  )
} finally {
  await browser.close()
}
