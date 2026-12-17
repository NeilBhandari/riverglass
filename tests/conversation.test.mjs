import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { makeWorker } from '../worker/index.ts'
import { sandboxOrigin } from '../shared/stay.ts'
import { validTrip } from '../shared/profile.ts'
import { storyRequest, validStory } from '../shared/story.ts'
import { interpret, mergeTrip } from '../src/preferences.ts'
import { combinePreferences, localScope, fitsDay } from '../src/conversation.ts'
import { installGuide } from '../src/guide.ts'
import city from '../src/data/citywide.json' with { type: 'json' }
import { extraPlaces } from '../src/cityData.ts'
import { createPlan, validPlan, setDay, themeNote, wishMatchers } from '../src/itinerary.ts'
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
