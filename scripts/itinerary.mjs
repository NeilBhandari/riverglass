import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-webgl'],
})
const errors = []
const url = pathToFileURL('dist/index.html').href
const dir = process.env.RIVERGLASS_QA || 'qa'
mkdirSync(dir, { recursive: true })
async function check(width, height) {
  const mobile = width < 901
  const p = await browser.newPage({
    viewport: { width, height },
    reducedMotion: 'reduce',
    isMobile: mobile,
    hasTouch: mobile,
  })
  p.setDefaultTimeout(7000)
  p.on('pageerror', (e) => {
    errors.push(String(e))
    console.error(e)
  })
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url())
  })
  const b = (name) => p.getByRole('button', { name, exact: true })
  const click = (name) => b(name).click()
  const field = (name) => p.getByLabel(name, { exact: true })
  const shot = (name) =>
    p.screenshot({
      path: dir + '/' + name + (mobile ? '-' + width : '') + '.png',
    })
  const ask = async (text) => {
    await field('Message trip planner').fill(text)
    await click('Send message')
  }
  const quick = async (text) => {
    await field('Quick trip actions').fill(text)
    await click('Send trip request')
  }
  const ready = () => p.waitForFunction(() => window.metrics?.frames > 5)
  const verify = async () => {
    assert.ok(
      await p.evaluate(() => {
        const panel = document.querySelector('.itinerary'),
          canvas = document.querySelector('canvas')
        const c = canvas.getBoundingClientRect(),
          r = panel.getBoundingClientRect()
        return (
          r.left >= 0 &&
          r.right <= innerWidth + 1 &&
          r.bottom <= innerHeight + 1 &&
          document.querySelector('.trip-scroll').scrollWidth <=
            document.querySelector('.trip-scroll').clientWidth + 1 &&
          // Pins can cover an individual point, but the 3D canvas must remain interactive.
          [0.35, 0.42, 0.5].some(
            (y) => document.elementFromPoint(c.width * 0.61, c.height * y) === canvas,
          ) &&
          (document.elementFromPoint(c.width * 0.61, c.height * 0.5) === canvas ||
            !!document.elementFromPoint(c.width * 0.61, c.height * 0.5)?.closest('.marker'))
        )
      }),
    )
  }
  try {
    await p.goto(url)
    await ready()
    await click('Plan my trip')
    await ask(
      'Five days for two adults, $850 for architecture and food, including hotels but excluding flights.',
    )
    await click('Dates are flexible')
    await click('Balanced')
    await click('Long walks')
    await click('Split my stay')
    await click('That’s everything')
    await shot('Phase1-Brief')
    await click('Build my itinerary')
    await p.waitForSelector('.timeline .visit')
    await verify()
    await click('Sunset')
    await shot('Itinerary')
    assert.equal(await p.locator('.visit').count(), 4)
    // Keep the canvas live and reacquire map clicks without hiding the day.
    const map = p.locator('canvas')
    await p.waitForFunction(() => document.querySelectorAll('.marker:not([hidden])').length >= 4)
    const before = await p.evaluate(() => window.metrics.markers[0])
    await map.focus()
    await p.keyboard.press('ArrowLeft')
    await p.waitForFunction((px) => Math.abs(window.metrics.markers[0][0] - px) > 1, before[0])
    await click('Zoom in')
    await p.locator('.marker:visible').first().click()
    await p.locator('.map-choice').waitFor()
    await verify()
    await click('Clear map selection')
    await click('Next day')
    await verify()
    await click('Stays')
    assert.equal(await p.locator('.stay-block').count(), 2)
    await shot('Hotel-split')
    await b('Split stay').first().click()
    await field('Find hotel').fill('Langham')
    await p.locator('.finder .pick-line:not(.emphasis)').first().click()
    await click('Save stay')
    assert.equal(await p.locator('.stay-block').count(), 3)
    await click('Undo trip change')
    assert.equal(await p.locator('.stay-block').count(), 2)
    await b('Edit stay').first().click()
    await shot('Stay-form')
    await p.getByLabel(/Per night for everyone/).fill('130')
    await click('Save stay')
    await click('Budget')
    assert.match(await p.locator('.spend').innerText(), /260/)
    await shot('Trip-budget')
    await click('Itinerary')
    await click('Edit stop 1')
    await shot('Trip-edit')
    await p.getByLabel('Minutes').fill('50')
    await click('Skyline')
    await click('Next viewpoint')
    await click('Explore map')
    await click('Zoom out')
    await verify()
    assert.equal(await p.getByLabel('Minutes').inputValue(), '50')
    await p.getByLabel(/Cost ·/).fill('12.50')
    await p.getByLabel('Per person').check()
    await click('Save changes')
    await click('Budget')
    assert.match(await p.locator('.spend').innerText(), /285/)
    await click('Itinerary')
    await click('Edit stop 2')
    await p.getByRole('spinbutton', { name: 'Day', exact: true }).fill('3')
    await click('Save changes')
    assert.match(await b('Jump to day').innerText(), /Day 3/)
    assert.equal(await p.locator('.visit').count(), 5)
    await click('Undo trip change')
    await click('Edit stop 2')
    await p.getByRole('button', { name: /Replace$/ }).click()
    await field('Find activity').fill('Tribune Tower')
    await p.locator('.finder .pick-line:not(.emphasis)').first().click()
    await click('Save changes')
    assert.match(await p.locator('.visit').nth(1).innerText(), /Tribune Tower/)
    await click('Edit stop 2')
    await click('Earlier')
    assert.match(await p.locator('.visit').first().innerText(), /Tribune Tower/)
    await quick('day 4')
    assert.match(await b('Jump to day').innerText(), /Day 4/)
    await quick('find a café')
    await p.locator('.finder .pick-line:not(.emphasis)').first().click()
    await click('Add to day 4')
    await click('Save trip')
    await p.reload()
    await ready()
    await click('My trip')
    await verify()
    assert.equal(await p.locator('.visit').count(), 5)
    await click('Night')
    await p.waitForFunction(() => document.querySelector('main').classList.contains('night'))
    await shot('Itinerary-night')
    await click('Edit stop 1')
    await click('Remove stop')
    assert.equal(await p.locator('.visit').count(), 4)
    await click('Undo trip change')
    assert.equal(await p.locator('.visit').count(), 5)
    if (!mobile) {
      const firstName = await p.locator('.visit strong').first().innerText()
      // Keep both grips in view throughout the drag, including on taller venue cards.
      const grips = p.locator('.handle')
      await grips.first().evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await grips.first().dragTo(grips.nth(1))
      assert.equal(await p.locator('.visit strong').nth(1).innerText(), firstName)
    }
    await click('Trip brief')
    await click('Edit Length')
    await ask('124 days')
    await click('Update itinerary')
    await quick('day 124')
    assert.match(await b('Jump to day').innerText(), /Day 124/)
    await click('Add a stop')
    await field('Find activity').fill('Coffee with Sam')
    await p.locator('.finder .pick-line.emphasis').last().click()
    await click('Add to day 124')
    await verify()
    await click('Save trip')
    await click('Minimize planner')
    await click('My trip')
    assert.match(await p.locator('.timeline').innerText(), /Coffee with Sam/)
    console.log('Itinerary, split stays, costs, save, edits and day 124 passed at', width)
  } catch (e) {
    await shot('Failure')
    console.error((await p.locator('.planner').innerText()).slice(0, 550))
    throw e
  } finally {
    await p.close()
  }
}
try {
  await check(1440, 900)
  await check(390, 844)
  await check(360, 640)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
