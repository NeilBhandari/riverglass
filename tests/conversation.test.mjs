import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { makeWorker } from '../worker/index.ts'
import { sandboxOrigin } from '../shared/stay.ts'
import { validTrip } from '../shared/profile.ts'
import { storyRequest, validStory } from '../shared/story.ts'
import { interpret, mergeTrip } from '../src/preferences.ts'
import { combinePreferences, localScope, fitsDay } from '../src/conversation.ts'
import { resolveEdit } from '../src/edits.ts'
import { localIntent } from '../src/editLanguage.ts'
import { installGuide, within, serves } from '../src/guide.ts'
import city from '../src/data/citywide.json' with { type: 'json' }
import { extraPlaces } from '../src/cityData.ts'
import { createPlan, fillOpenDay, validPlan, setDay, themeNote, wishMatchers } from '../src/itinerary.ts'
import { getItem } from '../src/discovery.ts'
import { storyParts } from '../src/story.ts'
import { blank, backup, importTrip, restorePins } from '../src/trips.ts'
import { shareTrip, readLink } from '../src/sharing.ts'
installGuide(readFileSync('public/riverglass-city/' + city.guide))
const family =
  'Make me a trip. My daughter loves cute things. My son loves boxing. My wife enjoys rooftop bars.'
const base = {
  start: 'Flexible',
  days: 1,
  travelers: 1,
  budget: 'Flexible',
  pace: 'Balanced',
  walking: 'Flexible',
  transport: 'Flexible',
  hotel: 'Already arranged',
  notes: 'Private detail',
}
const mock = async (input, result) => {
  const server = makeWorker(async (_, opts) => {
    const body = JSON.parse(opts.body)
    assert.deepEqual(JSON.parse(body.messages[1].content), input)
    return Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] })
  })
  const response = await server.fetch(
    new Request(sandboxOrigin + '/api/preferences', {
      method: 'POST',
      headers: { origin: sandboxOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }),
    { AI_FREE_ONLY: 'true', GROQ_API_KEY: 'fixture' },
  )
  return [response.status, await response.json()]
}
test('the same message can start a fresh plan from editing or the questionnaire', async () => {
  const local = interpret(family, 'intro').change
  assert.equal(localScope(family), 'new')
  assert.equal(localScope('Plan a four day trip. On the last day I want art.'), 'new')
  assert.equal(localScope('Change my trip to four days'), 'brief')
  assert.equal(localScope('Make stop 3 shorter'), undefined)
  assert.equal(localScope('Do not start another trip'), undefined)
  assert.equal(local.travelers, 4)
  const wishes = local.wishes.map((w, i) => ({
    ...w,
    terms: [w.theme],
    category: ['toys', 'fitness centre', 'restaurant'][i],
    when: 'any',
  }))
  const extraction = { fields: [], wishes }
  const [status, res] = await mock(
    { edit: true, text: family },
    { action: 'new_trip', day: '', target: '', value: '', to: '', time: '', ...extraction },
  )
  assert.equal(status, 200)
  assert.equal(res.scope, 'new')
  const [, intro] = await mock({ text: family, topic: 'intro', today: '2026-12-17' }, extraction)
  assert.deepEqual(intro.change, res.change)
  const profile = mergeTrip(base, combinePreferences(local, res.change))
  const plan = createPlan(profile)
  assert.ok(validPlan(plan))
  assert.equal(plan.profile.wishes.length, 3)
  assert.deepEqual(storyParts(plan).missing, [])
  assert.ok(plan.days[1].stops.some((s) => s.id.startsWith('poi/')))
  assert.equal(mergeTrip(profile, { interests: ['Food'] }, true).wishes, undefined)
  const j = { ...blank(), profile, plan }
  const restored = importTrip(backup(j))
  const share = shareTrip(plan, 'https://example.com/')
  assert.equal(share.omitted, 0)
  assert.equal(readLink(new URL(share.url).hash).plan.days[1].stops.length, plan.days[1].stops.length)
  for (const pin of restored.pins) extraPlaces.delete(pin.id)
  restorePins(restored)
  assert.ok(validPlan(restored.plan))
  assert.deepEqual(restored.profile.wishes, profile.wishes)
})
test('a changed family brief can use an empty day one without erasing an edited day two', () => {
  const previous = createPlan({ ...base, days: 2, interests: ['Architecture'] })
  const custom = { start: 600, end: 1170, flex: 30, buffer: 10 }
  const blankDay = setDay(previous, 1, [])
  blankDay.days[1].timing = custom
  const prior = setDay(blankDay, 2, [{ custom: 'Meet friends', time: 630, duration: 40 }])
  const profile = mergeTrip(prior.profile, interpret(family, 'intro').change)
  const fresh = createPlan(profile)
  assert.ok(fresh.days[1].stops.length && fresh.days[2].stops.length)
  const revised = createPlan(profile, prior)
  assert.ok(revised.days[1].stops.length > 1)
  assert.ok(revised.days[1].stops.some((s) => /boxing/i.test(getItem(s.id).name)))
  assert.equal(revised.days[1].timing, custom)
  assert.equal(revised.days[2], prior.days[2])
  assert.equal(prior.days[1].stops.length, 0)
  assert.equal(createPlan({ ...prior.profile, hotel: 'Flexible' }, prior).days[1], prior.days[1])
  assert.ok(validPlan(revised))
})
test('an open day in a saved trip can be filled separately and respects dates and used places', () => {
  const profile = mergeTrip({ ...base, days: 2 }, interpret(family, 'intro').change)
  profile.wishes.find((w) => w.theme === 'boxing').when = 1
  const original = createPlan(profile)
  const saved = setDay(original, 1, [])
  const fixed = fillOpenDay(saved, 1)
  assert.ok(validPlan(fixed))
  assert.equal(fixed.days[2], original.days[2])
  assert.equal(fixed.stays, original.stays)
  assert.equal(fixed.profile, original.profile)
  assert.ok(fixed.days[1].stops.some((s) => /boxing/i.test(getItem(s.id).name)))
  assert.ok(!fixed.days[1].stops.some((s) => fixed.days[2].stops.some((t) => t.id === s.id)))
  assert.equal(fillOpenDay(fixed, 1), fixed)
  assert.equal(fillOpenDay(saved, 3), saved)
  assert.deepEqual(saved.days[1].stops, [])
})
test('a conversational dinner edit searches places and times only the chosen day', () => {
  const profile = mergeTrip({ ...base, days: 2 }, interpret(family, 'intro').change)
  const saved = setDay(createPlan(profile), 1, [])
  const request = localIntent('Add a nice rooftop bar for dinner')
  const result = resolveEdit(saved, 1, request)
  assert.match(result.message, /dinner on day 1/i)
  assert.ok(result.options.length >= 2)
  for (const option of result.options) {
    assert.match(option.label, /rooftop/i)
    assert.equal(getItem(option.pick.id).kind, 'restaurant')
    assert.match(option.detail, /6:00 PM/)
    const preview = resolveEdit(saved, 1, request, option.pick)
    assert.equal(preview.kind, 'preview')
    assert.equal(preview.focus, 1)
    assert.equal(preview.plan.days[2], saved.days[2])
    assert.equal(preview.plan.days[1].stops[0].time, 1080)
    assert.deepEqual(saved.days[1].stops, [])
    assert.ok(validPlan(preview.plan))
  }
  const dated = localIntent('Add a nice rooftop bar in the Loop for dinner on the second day at 7 pm')
  const choices = resolveEdit(saved, 1, dated)
  const edited = resolveEdit(saved, 1, dated, choices.options[0].pick)
  assert.equal(edited.focus, 2)
  assert.equal(edited.plan.days[1], saved.days[1])
  assert.ok(edited.plan.days[2].stops.some((s) => s.time === 1140))
  const lunch = localIntent('Add a good Mexican restaurant in Pilsen for lunch on the first day')
  const restaurants = resolveEdit(saved, 2, lunch)
  assert.ok(restaurants.options.length > 1)
  for (const option of restaurants.options) {
    assert.match(option.detail, /12:00 PM/)
    assert.ok(within(getItem(option.pick.id), 'Pilsen'))
    assert.ok(serves(getItem(option.pick.id), 'mexican'))
  }
  const evening = setDay(saved, 1, [{ custom: 'Evening event', time: 1080, duration: 90 }])
  const venues = resolveEdit(evening, 1, request)
  const afterEvent = resolveEdit(evening, 1, request, venues.options[0].pick)
  assert.equal(afterEvent.plan.days[1].stops[0], evening.days[1].stops[0])
  assert.equal(afterEvent.plan.days[1].stops[1].time, 1185)
  assert.ok(!afterEvent.warnings.some((w) => w.includes('Too close')))
  assert.ok(afterEvent.warnings.some((w) => w.includes('finish window')))
  const closed = resolveEdit(saved, 1, localIntent('Add Wildberry Pancakes and Cafe for dinner'))
  assert.match(closed.message, /listed hours/)
  assert.deepEqual(closed.options, [])
  const replace = localIntent('Replace stop 1 with a nice rooftop bar for dinner on day 2')
  const choices2 = resolveEdit(saved, 1, replace)
  const preview = resolveEdit(saved, 1, replace, choices2.options[0].pick)
  assert.equal(preview.plan.days[2].stops.length, saved.days[2].stops.length)
  assert.equal(preview.plan.days[1], saved.days[1])
  assert.match(preview.after, /6:00 PM/)
  const no = resolveEdit(saved, 1, localIntent('Add an imaginary telescope shop for dinner'))
  assert.deepEqual(no.options, [])
})
test('unrequested placeholder fields do not invalidate or overwrite a multi-person brief', async () => {
  const fields = Object.entries({
    days: '2',
    travelers: '4',
    hotel: 'none',
    must: 'none',
    avoid: 'none',
    pace: 'Balanced',
    currency: 'USD',
    lodging: 'false',
    budget: 'Flexible',
  }).map(([name, value]) => ({ name, value }))
  const wishes = [
    { theme: 'cute things', who: 'daughter', when: 'late', category: 'gift', terms: ['stationery'] },
  ]
  const [status, answer] = await mock(
    { text: 'Two days. ' + family, topic: 'intro', today: '2026-12-17' },
    { fields, wishes },
  )
  assert.equal(status, 200)
  assert.deepEqual(Object.keys(answer.change).sort(), ['days', 'interests', 'travelers', 'wishes'])
  assert.equal(answer.change.wishes[0].when, undefined)
  assert.deepEqual(answer.change.wishes[0].searches, ['stationery', 'gift'])
})
test('a provider can suggest search terms for one edit, never substitute an unquoted target', async () => {
  const input = { edit: true, text: 'Add a fun place for a pug enthusiast' }
  const edit = localIntent(input.text)
  const wish = { theme: 'pug enthusiast', category: 'none', terms: ['dog park'], when: 'any', who: '' }
  const [status, answer] = await mock(input, { ...edit, fields: [], wishes: [wish] })
  assert.equal(status, 200)
  assert.deepEqual(answer.intent, edit)
  assert.deepEqual(answer.searches, ['dog park'])
  const result = resolveEdit(createPlan({ ...base, interests: ['Food'] }), 1, edit, {}, answer.searches)
  assert.match(result.message, /related places/)
  assert.ok(result.options.length)
  const [, invalid] = await mock(input, {
    ...edit,
    fields: [],
    wishes: [{ ...wish, theme: 'invented' }],
  })
  assert.equal(invalid.searches, undefined)
})
test('unseen interests keep separate dates, even with a weaker provider guess', () => {
  const input =
    'Plan a four day trip. On the first day I want gardens, later in the week I want vintage clothing and then jazz on the last day.'
  const local = interpret(input, 'intro').change
  const wishes = [
    { theme: 'gardens', when: 1 },
    { theme: 'vintage clothing', when: 'middle', searches: ['second hand'] },
    { theme: 'jazz', when: 'last' },
  ]
  const combined = combinePreferences(local, { wishes })
  assert.deepEqual(
    combined.wishes.map((w) => w.when),
    [1, 'late', 'last'],
  )
  assert.equal(combined.days, 4)
  const p = mergeTrip(base, combined)
  const plan = createPlan(p)
  const checks = wishMatchers(p)
  assert.equal(Object.keys(plan.days).length, 4)
  assert.ok(plan.days[1].stops.some((s) => checks[0](getItem(s.id))))
  assert.ok(plan.days[3].stops.some((s) => checks[1](getItem(s.id))))
  for (const [n, d] of Object.entries(plan.days)) {
    for (const s of d.stops)
      for (const [i, check] of checks.entries()) {
        if (check(getItem(s.id))) assert.ok(fitsDay(p, +n, p.wishes[i].when))
      }
  }
  assert.doesNotMatch(themeNote(p, plan.days[1], 1), /jazz/i)
  assert.equal(fitsDay({ ...p, start: '2027-01-03' }, 2, 'Monday'), true)
  assert.equal(fitsDay(base, 1, 'late'), false)
  const prior = setDay(plan, 1, [{ custom: 'A private morning', duration: 20 }])
  const refreshed = createPlan(p, prior)
  assert.deepEqual(refreshed.days[1], prior.days[1])
  assert.ok(storyParts(refreshed).missing.some((t) => t.includes('gardens')))
  assert.equal(validTrip({ wishes: [{ theme: 'history', when: -1 }] }), false)
  assert.equal(validTrip({ wishes: [{ theme: 'history', id: 'fake' }] }), false)
})
test('explanations cover the actual public stops in order with no private fields', async () => {
  const first = createPlan({ ...base, days: 6, interests: ['Architecture'] })
  const plan = setDay(first, 1, [...first.days[1].stops, { custom: 'Secret meeting', duration: 120 }])
  const parts = storyParts(plan)
  assert.ok(parts.pages.length >= 2)
  assert.equal(parts.privateStops, 1)
  for (const { body } of parts.pages) {
    assert.ok(storyRequest(body))
    assert.equal('minutes' in body.stops[0], false)
    assert.ok(Buffer.byteLength(JSON.stringify(body)) <= 4096)
    assert.doesNotMatch(JSON.stringify(body), /Private detail|Secret meeting|Already arranged/)
  }
  const { body } = parts.pages[0]
  const story = {
    overview: 'Take time to explore.',
    reasons: body.stops.map((s) => 'Consider ' + s.place + '.'),
  }
  assert.equal(validStory({ overview: 'Visit at sunset', reasons: story.reasons }, body), false)
  assert.equal(validStory({ ...story, reasons: [] }, body), false)
  assert.ok(!storyRequest({ ...body, notes: 'secret' }))
  const [code, res] = await mock(body, story)
  assert.equal(code, 200)
  assert.deepEqual(res.story, story)
  assert.equal(res.provider, 'Groq')
})
