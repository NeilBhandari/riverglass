import { serveTile } from './static-tile.mjs'
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { mkdirSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createPlan } from '../src/itinerary.ts'
import { makeWorker } from '../worker/index.ts'
import { askPath } from '../shared/profile.ts'
import { sandboxOrigin } from '../shared/stay.ts'

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-webgl'],
})
const errors = []
const dir = process.env.RIVERGLASS_QA || 'qa'
mkdirSync(dir, { recursive: true })
const key = 'riverglass.chicago.brief.v1'
const plan = JSON.parse(
  JSON.stringify(
    createPlan({
      days: 5,
      start: '2028-02-28',
      travelers: 2,
      hotel: 'Split my stay',
      budget: 600,
      currency: 'USD',
      lodging: true,
      flights: false,
      interests: ['Architecture', 'Food'],
      pace: 'Balanced',
      transport: 'Walk',
      walking: 'Moderate walks',
      notes: 'Do not send these notes',
    }),
  ),
)
async function check(width, height, online = false, repair = false) {
  const dinner = 'Add a nice rooftop bar for dinner'
  const initial = repair
    ? {
        ...plan,
        profile: {
          ...plan.profile,
          // Tue in May. Both seasonal and all-year choices can serve dinner.
          start: '2028-05-02',
          interests: ['Family fun'],
          wishes: [
            { theme: 'cute things', who: 'daughter', searches: ['toy shop'] },
            { theme: 'boxing', who: 'son' },
            { theme: 'rooftop bars', who: 'wife' },
          ],
        },
        days: { ...plan.days, 1: { stops: [], edited: true } },
      }
    : plan
  const mobile = width < 901
  const p = await browser.newPage({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'reduce',
  })
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(8500)
  const b = (name) => p.getByRole('button', { name, exact: true })
  const click = (name) => b(name).click()
  const saved = () =>
    p.evaluate(() => {
      const id = localStorage.getItem('riverglass.chicago.current.v1')
      return JSON.parse(localStorage.getItem('riverglass.chicago.trip.v1.' + id)).plan
    })
  const shot = (name) => p.screenshot({ path: dir + '/' + name + (mobile ? '-' + width : '') + '.png' })
  const ask = async (text) => {
    await p.getByLabel('Quick trip actions').fill(text)
    await click('Send trip request')
  }
  await p.addInitScript(
    ({ key, plan }) => {
      if (!localStorage.getItem(key))
        localStorage.setItem(key, JSON.stringify({ version: 2, day: 1, plan }))
    },
    { key, plan: initial },
  )
  const calls = []
  const pending = Promise.withResolvers()
  let now = 0,
    release
  const delayed = new Promise((resolve) => {
    release = resolve
  })
  const worker = makeWorker(
    async (_, init) => {
      const body = JSON.parse(init.body)
      calls.push(JSON.parse(body.messages[1].content))
      if (repair) {
        // A model may return a whole-trip preference instead of a single meal.
        const content = JSON.stringify({
          action: 'update_trip',
          day: '',
          target: '',
          value: '',
          time: '',
          to: '',
          fields: [],
          wishes: [
            { theme: 'rooftop bar', who: '', when: 'any', category: 'restaurant', terms: ['sky bar'] },
          ],
        })
        return Response.json({ choices: [{ message: { content } }] })
      }
      if (calls.length === 1) return new Response(null, { status: 429 })
      if (calls.length === 3) {
        pending.resolve()
        await delayed
        return new Response(null, { status: 503 })
      }
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                action: 'duration',
                target: 'first stop',
                value: '90 minutes',
                day: 'day 2',
                time: '',
                to: '',
              }),
            },
          },
        ],
      })
    },
    () => now,
  )
  if (online) {
    const local = readFileSync('dist-local/index.html')
    await p.route('**/*', async (route) => {
      const r = route.request()
      if (await serveTile(route, sandboxOrigin)) return
      if (r.url() === sandboxOrigin + '/')
        return route.fulfill({ contentType: 'text/html', body: local })
      if (r.url() !== sandboxOrigin + askPath) {
        errors.push(r.url())
        return route.abort()
      }
      now += 7000
      const res = await worker.fetch(
        new Request(r.url(), { method: r.method(), headers: r.headers(), body: r.postData() }),
        {
          AI_FREE_ONLY: 'true',
          GROQ_API_KEY: 'fixture',
          CF_AI_TOKEN: 'fixture',
          CF_AI_ACCOUNT_ID: 'a'.repeat(32),
        },
      )
      await route.fulfill({
        status: res.status,
        contentType: 'application/json',
        body: await res.text(),
      })
    })
  } else
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url())
    })
  const start = async () => {
    await p.waitForFunction(() => window.metrics?.frames > 4)
    await click('My trip')
    if (!repair) await p.locator('.visit').first().waitFor()
  }
  try {
    await p.goto(online ? sandboxOrigin : pathToFileURL('dist/index.html').href)
    await start()
    if (repair) {
      await click('Plan day 1')
      await p.locator('.visit').first().waitFor({ timeout: 20000 })
      await click('Save trip')
      const filled = await saved()
      assert.deepEqual(filled.days[2], plan.days[2])
      assert.ok(filled.days[1].stops.length)
      await click('Undo trip change')
      await b('Plan day 1').waitFor()
      await click('Use AI')
      await ask(dinner)
      await p.getByText('Where would you like dinner on day 1?').waitFor()
      const choices = p.locator('.edit-options button')
      assert.ok((await choices.count()) >= 2)
      assert.ok((await choices.allInnerTexts()).every((t) => /rooftop/i.test(t) && /6:00 PM/.test(t)))
      await shot('Dinner-choices')
      await choices.first().click()
      await b('Apply change').waitFor({ timeout: 20000 })
      assert.match(await p.locator('.edit-scope').innerText(), /Day 1 only/)
      assert.match(await p.locator('.edit-diff').innerText(), /6:00 PM/)
      await click('Apply change')
      await click('Save trip')
      const edited = await saved()
      assert.equal(edited.days[1].stops.length, 1)
      assert.equal(edited.days[1].stops[0].time, 1080)
      assert.deepEqual(edited.days[2], plan.days[2])
      assert.deepEqual(calls, [{ edit: true, text: dinner }])
      assert.equal(edited.days[1].stops[0].id, 'node/8561339618')
      await p.reload()
      await start()
      await p.locator('.visit').first().waitFor()
      await ask('Make it 60 minutes')
      await click('Apply change')
      await click('Save trip')
      assert.equal((await saved()).days[1].stops[0].duration, 60)
      assert.deepEqual(calls, [{ edit: true, text: dinner }])
      await p.getByRole('button', { name: /Locate stop 1 Cindy/ }).click()
      await p.locator('.visitor .visit-toggle').click()
      const visitor = p.locator('.visitor-body')
      assert.match(await visitor.innerText(), /All ages/)
      assert.equal(
        await visitor.locator('a').first().getAttribute('href'),
        'https://cindysrooftop.com/contact',
      )
      await visitor.scrollIntoViewIfNeeded()
      await shot('Visitor-card')
      await click('Daily schedule')
      await click('Trip default')
      await p.getByText('Arrival, hotel & group', { exact: true }).click()
      await p.getByLabel('Arrive in Chicago').fill('14:30')
      await p.getByLabel('Leave Chicago').fill('13:45')
      await p.getByLabel('Youngest age').fill('12')
      await p.getByLabel('Youngest age').blur()
      await shot('Travel-options')
      await click('Apply schedule')
      await click('Save trip')
      assert.deepEqual((await saved()).profile.travel, { arrival: 870, departure: 825, youngest: 12 })
      await click('Review trip')
      await click('Forget this stop')
      await click('Save trip')
      assert.equal((await saved()).memory, undefined)
      return
    }
    if (online) {
      const text = 'I’d love 90 minutes at the first stop on day 2 if that works'
      await click('Use AI')
      await ask(text)
      await p.getByText('Cloudflare', { exact: true }).waitFor()
      assert.deepEqual(calls, [
        { edit: true, text },
        { edit: true, text },
      ])
      await click('Apply change')
      await click('Save trip')
      const next = await saved()
      assert.equal(next.days[2].stops[0].duration, 90)
      assert.deepEqual(next.days[1], plan.days[1])
      await ask('Remove stop 1 on day 2')
      await Promise.race([pending.promise, p.waitForTimeout(5000)])
      assert.equal(calls.length, 3)
      await click('Cancel')
      release()
      await ask('Move stop 1 to 10 am')
      await p.getByText(/AI unavailable/).waitFor()
      await click('Cancel')
      assert.equal(calls.length, 3)
      await ask('Change my medical appointment')
      await p.getByText('Kept on device').waitFor()
      assert.equal(calls.length, 3)
      assert.deepEqual(await saved(), next)
      return
    }
    await click('See example trip edits')
    await p.locator('.edit-options button').first().click()
    assert.match(await p.getByLabel('Quick trip actions').inputValue(), /10:30/)
    await ask('Move stop 2 to day 3 at 4 pm')
    await b('Apply change').waitFor()
    await click('Sunset')
    await p.waitForFunction(() => window.metrics?.markers.length > 1)
    await shot('Trip-edit-preview')
    const marker = await p.evaluate(() => window.metrics.markers[0][0])
    await p.locator('canvas').focus()
    await p.keyboard.press('ArrowLeft')
    await p.waitForFunction((x) => Math.abs(window.metrics.markers[0][0] - x) > 1, marker)
    assert.ok(
      await p.evaluate(() => {
        const panel = document.querySelector('.itinerary'),
          scroll = panel.querySelector('.trip-scroll')
        const r = panel.getBoundingClientRect(),
          canvas = document.querySelector('canvas'),
          c = canvas.getBoundingClientRect()
        return (
          r.left >= 0 &&
          r.right <= innerWidth + 1 &&
          r.bottom <= innerHeight + 1 &&
          scroll.scrollWidth <= scroll.clientWidth + 1 &&
          document.elementFromPoint(c.width * 0.61, c.height * 0.5) === canvas
        )
      }),
    )
    assert.deepEqual(await saved(), plan)
    await click('Apply change')
    assert.match(await b('Jump to day').innerText(), /Day 3/)
    assert.equal(await p.locator('.visit').count(), 5)
    await click('Undo trip change')
    assert.match(await b('Jump to day').innerText(), /Day 1/)
    assert.equal(await p.locator('.visit').count(), 4)
    await p.locator('.marker:visible').first().click()
    await p.locator('.map-choice').waitFor()
    const picked = await p.locator('.map-choice strong').innerText()
    await ask('Move it 30 minutes later')
    assert.ok((await p.locator('.edit-diff').innerText()).includes(picked))
    await click('Cancel')
    await click('Clear map selection')
    await ask('Replace lunch on day 2 with a café')
    await p.locator('.edit-options button').first().click()
    await click('Choose again')
    await p.locator('.edit-options button').nth(1).click()
    await click('Cancel')
    assert.equal(await b('Undo trip change').count(), 0)
    await ask('Stay at The Langham for night 2')
    await click('Apply change')
    await click('Save trip')
    const newPlan = await saved()
    assert.deepEqual(newPlan.days, plan.days)
    assert.equal(newPlan.stays.length, 3)
    await click('Itinerary')
    await ask('Set stop 2 to $15 per person on day 3')
    await click('Apply change')
    await click('Save trip')
    const result = await saved()
    newPlan.days[3].stops[1].price = 15
    newPlan.days[3].stops[1].perPerson = true
    newPlan.days[3].edited = true
    newPlan.memory = { day: 3, index: 1 }
    assert.deepEqual(result, newPlan)
    await p.reload()
    await start()
    assert.deepEqual(await saved(), result)
    assert.match(await b('Jump to day').innerText(), /Day 3/)
    await ask('Lock stop 1 and make stop 2 50 minutes')
    await b('Apply all').waitFor()
    assert.equal(await p.locator('.edit-steps li').count(), 2)
    assert.deepEqual(await saved(), result)
    await shot('Combined-edits')
    await ask('Actually, move that to Friday at 2 pm')
    await b('Apply all').waitFor()
    assert.equal(await p.locator('.edit-steps li').count(), 3)
    await click('Apply all')
    await click('Save trip')
    const grouped = await saved()
    assert.equal(grouped.days[3].stops[0].locked, true)
    const moved = grouped.days[5].stops.find((s) => s.id === result.days[3].stops[1].id)
    assert.equal(moved.time, 840)
    assert.equal(moved.duration, 50)
    assert.deepEqual(grouped.days[1], result.days[1])
    await ask('Make it 35 minutes')
    await b('Apply change').waitFor()
    assert.match(await p.locator('.edit-scope').innerText(), /Day 5 only/)
    await click('Apply change')
    await click('Undo trip change')
    await click('Undo trip change')
    await click('Save trip')
    assert.deepEqual(await saved(), result)
    await b('Follow route').waitFor()
    await click('Edit stop 3')
    await click('See alternatives')
    assert.ok((await p.locator('.edit-options').innerText()).includes('m away'))
    await shot('Alternatives')
    await p.getByRole('button', { name: /^Lock stop at/ }).click()
    await click('Edit stop 3')
    await click('Unlock stop')
    await ask('Move stop 2 to 8 am')
    await b('Suggest a time fix').waitFor()
    await click('Suggest a time fix')
    await b('Apply with fix').waitFor()
    await shot('Timing-fix')
    await click('Cancel')
  } catch (e) {
    console.error(
      (
        await p
          .locator('.itinerary')
          .textContent()
          .catch(() => '')
      )?.slice(0, 500),
    )
    await shot('Edit-failure')
    throw e
  } finally {
    release()
    await p.close()
  }
}
try {
  for (const args of [
    [1380, 900],
    [390, 844],
    [1280, 780, true],
    [390, 844, true, true],
  ]) {
    await check(...args)
    console.log('Passed', args[0], args[2] ? 'mocked Worker' : 'on device')
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
