import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mergeTrip } from '../src/preferences.ts'
import { makeWorker } from '../worker/index.ts'
import { sandboxOrigin } from '../shared/stay.ts'
import { splitEdits, validFragments } from '../shared/edits.ts'
import { localIntent } from '../src/editLanguage.ts'
import { runEdits, readOperations, adjustedPreview } from '../src/requests.ts'
import { alternatives, repairDay, interestsFor } from '../src/suggestions.ts'
import { createPlan, setDay, schedule, validPlan, nameOf, moveStop } from '../src/itinerary.ts'
import { reviewPlan } from '../src/review.ts'
import { blank, backup, importTrip } from '../src/trips.ts'
import { shareTrip } from '../src/sharing.ts'
import { installGuide } from '../src/guide.ts'
import { getItem } from '../src/discovery.ts'
import city from '../src/data/citywide.json' with { type: 'json' }

installGuide(readFileSync('public/riverglass-city/' + city.guide))
const p = {
  days: 5,
  start: '2028-02-28',
  travelers: 2,
  budget: 'Flexible',
  hotel: 'Already arranged',
  interests: ['Architecture', 'Food'],
  pace: 'Balanced',
  transport: 'Flexible',
  walking: 'Flexible',
  notes: 'None',
}
const plan = createPlan(p)
function ask(source, text, args = {}, choices = {}) {
  const ops = readOperations(text) ?? [{ intent: localIntent(text) }]
  return runEdits({ source, day: 1, ...args }, ops, choices)
}

test('atomic edits retain initial numbers, price and other days after a deletion and move', () => {
  const original = structuredClone(plan)
  const result = ask(plan, 'Remove stop 1, move stop 2 to day 3 at 4 pm and make it 50 minutes')
  assert.equal(result.kind, 'preview')
  assert.equal(result.steps.length, 3)
  assert.equal(result.focus, 3)
  const stop = result.plan.days[3].stops[result.reference.index]
  assert.equal(stop.id, plan.days[1].stops[1].id)
  assert.equal(stop.time, 960)
  assert.equal(stop.duration, 50)
  assert.equal(result.plan.days[2], plan.days[2])
  assert.equal(result.plan.days[1].stops.length, 2)
  assert.ok(validPlan(result.plan))
  assert.deepEqual(plan, original)
  const req = ask(plan, 'Move stop 1 to 11 am and remove stop 2 on day 12')
  assert.equal(req.kind, 'question')
  assert.equal(req.step, 1)
  assert.equal(req.plan, undefined)
  assert.deepEqual(plan, original)
})
test('follow-ups work in preview, after acceptance and across days, with explicit selection first', () => {
  const first = ask(plan, 'Make stop 2 51 minutes')
  const phrase = 'Actually, move that to Friday'
  assert.equal(splitEdits(phrase).length, 1)
  const pending = ask(plan, phrase, { pending: first })
  assert.equal(pending.steps.length, 2)
  assert.equal(pending.reference.day, 5)
  assert.equal(pending.plan.days[5].stops[pending.reference.index].duration, 51)
  const accepted = ask(pending.plan, 'Make it 35 minutes', { memory: pending.reference })
  assert.equal(accepted.focus, 5)
  const picked = ask(plan, 'Make it 32 minutes', {
    memory: first.reference,
    selected: plan.days[1].stops[3].id,
  })
  assert.equal(picked.reference.index, 3)
  assert.equal(ask(plan, 'Move that to Friday').kind, 'question')
  const earlier = ask(first.plan, 'Actually, 2 pm instead', { memory: first.reference })
  assert.equal(earlier.plan.days[1].stops[earlier.reference.index].time, 840)
})
test('guided choices stay within a batch and different prompts can reuse the selected stop', () => {
  const msg = 'Add a nice rooftop bar for dinner on day 2 and then make it 65 minutes'
  const q = ask(plan, msg)
  assert.ok(q.options.length > 1)
  const picked = q.options[0].pick
  const result = ask(plan, msg, {}, { 0: picked })
  assert.equal(result.steps.length, 2)
  const s = result.plan.days[2].stops[result.reference.index]
  assert.equal(s.id, picked.id)
  assert.equal(s.duration, 65)
  assert.equal(s.time, 1080)
  assert.equal(result.plan.days[1], plan.days[1])
  const next = ask(result.plan, 'Add a café nearby', { memory: result.reference })
  assert.match(next.options[0].detail, /km from/)
})
test('locks survive re-planning and backups but private lock state is not in a public copy', () => {
  const result = ask(plan, 'Lock stop 1')
  const locked = result.plan
  assert.equal(locked.days[1].stops[0].locked, true)
  assert.equal(locked.days[1].stops[0].time, schedule(plan, 1).stops[0].time)
  for (const text of [
    'Remove stop 1',
    'Move stop 1 to day 3',
    'Replace stop 1 with a café',
    'Swap stops 2 and 1',
    'Make stop 1 30 minutes',
  ]) {
    assert.match(ask(locked, text).message, /locked/)
  }
  assert.equal(moveStop(locked, 1, 0, 2, 0), locked)
  assert.equal(createPlan({ ...p, interests: ['History'] }, locked).days[1], locked.days[1])
  const j = { ...blank(), profile: p, plan: locked }
  assert.ok(importTrip(backup(j)).plan.days[1].stops[0].locked)
  assert.equal(shareTrip(locked, 'https://example.com/').item.plan.days[1].stops[0].locked, undefined)
  assert.equal(validPlan(setDay(plan, 1, [{ custom: 'invalid', duration: 45, locked: true }])), false)
  const unlocked = ask(locked, 'Unlock stop 1 and move it to day 4')
  assert.equal(unlocked.focus, 4)
  assert.equal(unlocked.plan.days[4].stops[unlocked.reference.index].locked, undefined)
})
test('repair reserves travel and buffers, respects locked appointments and previews changes', () => {
  const stops = [
    { custom: 'Meeting', duration: 60, locked: true, time: 600 },
    { custom: 'Lunch', duration: 40, time: 620 },
  ]
  const clash = setDay(plan, 1, stops)
  const view = schedule(clash, 1)
  view.stops[1].leg = { meters: 2000, minutes: 20, points: [] }
  const repair = repairDay(clash, 1, view)
  assert.equal(repair.plan.days[1].stops[0], stops[0])
  assert.equal(repair.plan.days[1].stops[1].time, 695)
  assert.equal(repair.plan.days[2], plan.days[2])
  assert.ok(!schedule(repair.plan, 1).stops.some((s) => s.warnings.length))
  const blocked = setDay(
    plan,
    1,
    stops.map((s) => ({ ...s, locked: true })),
  )
  assert.equal(repairDay(blocked, 1, schedule(blocked, 1)), undefined)
  const draft = ask(clash, 'Move stop 2 to 10:30 am')
  assert.ok(draft.warnings.length > 0)
  const resolved = adjustedPreview(clash, draft)
  assert.equal(resolved.warnings.length, 0)
  assert.equal(clash.days[1].stops[1].time, 620)
  const flexible = setDay(plan, 1, [...stops, { custom: 'Flexible afternoon', duration: 35 }])
  const suggestion = repairDay(flexible, 1, schedule(flexible, 1))
  assert.equal(suggestion.plan.days[1].stops[2].time, undefined)
  assert.equal(schedule(suggestion.plan, 1).stops[2].warnings.length, 0)
})
test('trip-wide review catches sparse days, duplicates and impossible travel beyond the open day', () => {
  const lost = {
    ...plan,
    profile: { ...p, days: 4000000 },
    days: {
      1: plan.days[1],
      3: {
        stops: [
          { id: plan.days[1].stops[0].id, time: 540, duration: 30 },
          { id: plan.days[1].stops[1].id, time: 570, duration: 30 },
        ],
      },
    },
  }
  const review = reviewPlan(lost, 1, schedule(lost, 1))
  assert.equal(review.tips.find((t) => t.key === 'empty').day, 2)
  assert.ok(review.tips.some((t) => t.key === 'repeat' && t.day === 3))
  assert.ok(review.tips.some((t) => t.key === 'travel' && t.day === 3))
  assert.equal(Object.keys(lost.days).length, 2)
})
test('personal alternatives are drawn from unused mapped options and explain their fit', () => {
  const profile = { ...p, wishes: [{ theme: 'boxing', who: 'partner' }] }
  const first = createPlan(profile)
  const i = first.days[1].stops.findIndex((s) => /boxing/i.test(nameOf(s)))
  assert.ok(i >= 0)
  const venue = getItem(first.days[1].stops[i].id)
  assert.ok(interestsFor(first, 1)(venue).includes('partner · boxing'))
  const options = alternatives(first, 1, i, 720)
  assert.ok(options.length && options.some((o) => o.detail.includes('partner · boxing')))
  assert.ok(
    options.every(
      (o) => getItem(o.id) && !Object.values(first.days).some((d) => d.stops.some((s) => s.id === o.id)),
    ),
  )
})

test('four family requests respect people, relative location and different weekdays in one preview', () => {
  const family = createPlan(
    mergeTrip(
      { ...p, travelers: 4, start: '2028-02-29', interests: undefined },
      {
        wishes: [
          { theme: 'cute things', who: 'daughter', searches: ['toy', 'craft', 'gallery'] },
          { theme: 'boxing', who: 'son', searches: ['boxing gym', 'boxing match', 'sports bar'] },
          {
            theme: 'rooftop bars',
            who: 'wife',
            searches: ['rooftop bar', 'sky lounge', 'high-rise cocktail'],
          },
        ],
        interests: ['cute things', 'boxing', 'rooftop bars', 'Family fun'],
      },
    ),
  )
  const text =
    'Keep the boxing gym on Tuesday, move the rooftop dinner to Friday, find something cute for my daughter nearby, and make Wednesday more relaxed.'
  const choices = {}
  let result = ask(family, text)
  assert.equal(result.kind, 'question')
  assert.match(result.message, /lock/i)
  for (let i = 0; i < 5 && result.kind === 'question'; i++) {
    const { step, options } = result
    assert.ok(options.length, result.message)
    choices[step] = { ...choices[step], ...options[0].pick }
    result = ask(family, text, {}, choices)
  }
  assert.equal(result.kind, 'preview')
  assert.equal(result.steps.length, 4)
  assert.ok(result.plan.days[1].stops.some((s) => s.locked && /boxing/i.test(nameOf(s))))
  const friday = result.plan.days[4].stops
  const dinner = friday.findIndex((s) => /rooftop/i.test(nameOf(s)))
  assert.ok(dinner > 0)
  assert.equal(friday[dinner].time, 1080)
  assert.equal(friday[dinner - 1].id, choices[2].id)
  assert.ok(interestsFor(family, 4)(getItem(choices[2].id)).includes('daughter · cute things'))
  assert.equal(result.plan.days[2].stops.length, family.days[2].stops.length - 2)
  assert.equal(result.plan.days[5], family.days[5])
  assert.deepEqual(result.warnings, [])
  assert.ok(validPlan(result.plan))
})
test('a new arrival cannot take over a stop number missing from the original day', () => {
  const one = setDay(plan, 1, [plan.days[1].stops[0]])
  const result = ask(one, 'Move stop 1 on day 2 to day 1 and remove stop 2 on day 1')
  assert.equal(result.kind, 'question')
  assert.match(result.message, /original plan/)
})
test('a partial model reply can still complete locally when the request is clear', () => {
  const text = 'Lock stop 1 on day 1, move stop 2 to day 3 at 4 pm and make it 50 minutes.'
  const reply = splitEdits(text).map((quote, i) => ({
    ...localIntent(quote),
    quote,
    ...(i === 2 ? { action: 'clarify' } : {}),
  }))
  const ops = readOperations(text, reply)
  assert.equal(ops.length, 3)
  const result = runEdits({ source: plan, day: 1 }, ops)
  assert.equal(result.kind, 'preview')
  assert.equal(result.plan.days[3].stops[result.reference.index].duration, 50)
  assert.equal(result.plan.days[1].stops[0].locked, true)
})

test('provider splits take a single inference with no history and cannot smuggle an unrelated change', async () => {
  const text = 'Lock stop 1 and make stop 2 33 minutes'
  const quotes = splitEdits(text)
  const changes = quotes.map((quote) => ({ ...localIntent(quote), quote }))
  assert.ok(validFragments(changes, text))
  assert.ok(!validFragments(changes.slice().reverse(), text))
  assert.ok(!validFragments(changes, text + ' and remove stop 4'))
  assert.ok(!validFragments([{ ...changes[0], target: 'stop 2' }, changes[1]], text))
  assert.equal(readOperations(Array(7).fill('Lock stop 1').join(' and ')), undefined)
  let calls = 0
  const worker = makeWorker(async (_, init) => {
    calls++
    const sent = JSON.parse(JSON.parse(init.body).messages[1].content)
    assert.deepEqual(sent, { edit1: quotes[0], edit2: quotes[1] })
    const content = JSON.stringify({ edit1: localIntent(sent.edit1), edit2: localIntent(sent.edit2) })
    return Response.json({ choices: [{ message: { content } }] })
  })
  const r = await worker.fetch(
    new Request(sandboxOrigin + '/api/preferences', {
      method: 'POST',
      headers: { origin: sandboxOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ edit: true, text }),
    }),
    { AI_FREE_ONLY: 'true', GROQ_API_KEY: 'fixture' },
  )
  assert.equal(r.status, 200)
  assert.deepEqual((await r.json()).changes, changes)
  assert.equal(calls, 1)
})
