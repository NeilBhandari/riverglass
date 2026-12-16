import test from 'node:test'
import assert from 'node:assert/strict'
import { makeWorker } from '../worker/index.ts'
import { askPath } from '../shared/profile.ts'
import { sandboxOrigin } from '../shared/stay.ts'
import { providerIntent, validIntent, validEditRequest } from '../shared/edits.ts'
import { localIntent, parseDay, parseTime, multipleEdits, priceRequest } from '../src/editLanguage.ts'
import { resolveEdit } from '../src/edits.ts'
import { hotels } from '../src/discovery.ts'
import { createPlan, nameOf, validPlan, setDay, stayOn, schedule, costOf } from '../src/itinerary.ts'

const profile = {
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
  notes: 'None',
}
const base = createPlan(profile)
const pristine = structuredClone(base)
const parse = (text, p = base, n = 1, pick = {}) => {
  const intent = localIntent(text)
  assert.ok(intent, text)
  return resolveEdit(p, n, intent, pick)
}
function apply(text, p = base, n = 1, pick = {}) {
  const result = parse(text, p, n, pick)
  assert.equal(result.kind, 'preview', result.message)
  assert.ok(validPlan(result.plan))
  assert.equal(result.plan.profile, p.profile)
  assert.deepEqual(base, pristine)
  return result.plan
}
test('landmark nicknames resolve in the brief and in targeted day edits', () => {
  const plan = createPlan({ ...profile, must: 'The Bean and Sears Tower' })
  const ids = plan.days[1].stops.map((s) => s.id)
  assert.ok(ids.includes('way/137060274') && ids.includes('way/380868216'))
  const removed = apply('Remove The Bean from day 1', plan)
  assert.deepEqual(
    removed.days[1].stops.map((s) => s.id),
    ids.filter((id) => id !== 'way/137060274'),
  )
  const restored = apply('Add The Bean on day 1', removed)
  assert.ok(restored.days[1].stops.some((s) => s.id === 'way/137060274'))
  assert.deepEqual(plan.days[2], restored.days[2])
  assert.deepEqual(plan.stays, restored.stays)
})
test('a cross-day move changes only source and destination and retains the visit details', () => {
  const mine = { custom: 'Meet Sam', price: 19, perPerson: true, duration: 65, time: 1200 }
  const plan = setDay(base, 2, [...base.days[2].stops, mine])
  const before = structuredClone(plan)
  const next = apply('Could you move the last stop from day 2 to day 4 at 6:30 pm?', plan)
  assert.deepEqual(plan, before)
  assert.deepEqual(next.days[2].stops, base.days[2].stops)
  assert.deepEqual(next.days[4].stops.at(-1), { ...mine, time: 1110 })
  for (const n of [1, 3, 5]) assert.equal(next.days[n], plan.days[n])
  assert.equal(next.stays, base.stays)
  assert.deepEqual(costOf(next), costOf(plan))
})
test('the visible day is the default, named and ordinal stops both work', () => {
  const next = apply('Remove the second stop', base, 3)
  assert.equal(next.days[3].stops.length, 3)
  assert.equal(next.days[1], base.days[1])
  const name = nameOf(base.days[1].stops[1])
  assert.deepEqual(
    apply('Remove ' + name).days[1].stops,
    base.days[1].stops.filter((_, i) => i !== 1),
  )
  assert.equal(apply('move stop 1 to 8 am').days[1].stops[0].time, 480)
  assert.equal(apply('On day 2, make the first stop 1.5 hours').days[2].stops[0].duration, 90)
  assert.equal(apply('Change stop 2 to 40 minutes').days[1].stops[1].duration, 40)
})
test('relative times resolve against the selected stop without crossing midnight', () => {
  const day = schedule(base, 1)
  for (const [text, offset] of [
    ['Push stop 2 back an hour', 60],
    ['Move stop 2 30 minutes earlier', -30],
    ['Make stop 2 half an hour later', 30],
  ]) {
    const next = apply(text)
    assert.equal(
      next.days[1].stops.find((s) => s.id === day.stops[1].stop.id).time,
      day.stops[1].time + offset,
    )
  }
  assert.equal(parse('Move stop 2 16 hours later').kind, 'question')
})
test('a named visit on another day requires explicit selection', () => {
  const p = setDay(base, 3, [{ custom: 'Meet Tamara', duration: 45 }])
  const text = 'Remove Meet Tamara'
  const q = parse(text, p)
  assert.equal(q.kind, 'question')
  assert.equal(q.options[0].pick.sourceDay, 3)
  const next = apply(text, p, 1, q.options[0].pick)
  assert.equal(next.days[1], base.days[1])
  assert.equal(next.days[3].stops.length, 0)
})
test('replacement requires a mapped choice, preserves duration and pin, drops the old price', () => {
  const stops = [...base.days[2].stops]
  stops[2] = { ...stops[2], price: 40, perPerson: true, time: 790, duration: 53 }
  const plan = setDay(base, 2, stops)
  const text = 'Replace lunch with a café on day 2'
  assert.equal(
    localIntent('Can we swap out the second stop for a café instead?').target,
    'the second stop',
  )
  const decision = parse(text, plan)
  assert.equal(decision.kind, 'question')
  assert.ok(decision.options.length > 1)
  const pick = decision.options[0].pick
  const next = apply(text, plan, 1, pick)
  assert.deepEqual(next.days[2].stops[2], { id: pick.id, duration: 53, time: 790 })
  assert.equal(next.days[2].stops[1], stops[1])
  assert.equal(parse('replace stop 1 with an imaginary observatory').kind, 'question')
  assert.equal(parse('replace stop 1 with a cafe', base, 1, { id: 'nonexistent' }).kind, 'question')
})
test('ambiguous references allow a local choice and never silently delete both', () => {
  const plan = setDay(base, 1, [
    { custom: 'Coffee with Dad', duration: 40 },
    { custom: 'Coffee with Joey', duration: 60 },
  ])
  const q = parse('Remove coffee', plan)
  assert.equal(q.kind, 'question')
  assert.equal(q.options.length, 2)
  assert.deepEqual(apply('Remove coffee', plan, 1, q.options[1].pick).days[1].stops, [
    plan.days[1].stops[0],
  ])
})
test('adding to a distant open day leaves sparse trip storage intact', () => {
  const p = createPlan({ ...profile, days: 1250, start: 'Flexible' })
  const text = 'Add a café on day 1240 at 4:15 pm'
  const q = parse(text, p)
  const next = apply(text, p, 1, q.options[0].pick)
  assert.equal(next.days[1240].stops[0].time, 975)
  assert.equal(next.days[1241], undefined)
  assert.equal(next.days[1], p.days[1])
  assert.equal(Object.keys(next.days).length, Object.keys(p.days).length + 1)
})
test('one hotel edit splits only overlapping nights and keeps all visits and unrelated rates', () => {
  const plan = { ...base, stays: [{ from: 1, until: 5, id: hotels[0].id, rate: 145 }] }
  const next = apply('Stay at The Langham for nights 2-3', plan)
  assert.equal(next.days, plan.days)
  assert.deepEqual(
    next.stays.map((s) => [s.from, s.until, s.rate]),
    [
      [1, 2, 145],
      [2, 4, undefined],
      [4, 5, 145],
    ],
  )
  assert.match(nameOf(stayOn(next, 2)), /Langham/)
  assert.equal(costOf(next).lodging, 290)
  assert.equal(parse('stay at The Langham for night 5').kind, 'question')
  assert.equal(parse('stay at The Langham for nights 3-2').kind, 'question')
  const single = apply('Change the hotel on day 2 to The Langham')
  assert.match(nameOf(stayOn(single, 2)), /Langham/)
  assert.equal(stayOn(single, 3).id, stayOn(base, 3).id)
  assert.equal(parse('Change my hotel to The Langham').kind, 'question')
  const q = parse('stay in River North for night 3')
  assert.ok(q.options.length > 1)
  assert.equal(apply('stay in River North for night 3', base, 1, q.options[0].pick).days, base.days)
})
test('swap keeps reservation slots and price changes never guess an amount or currency', () => {
  const stops = [...base.days[1].stops]
  stops[0] = { ...stops[0], time: 545, price: 25 }
  const swapped = apply('Swap stops 1 and 2', setDay(base, 1, stops))
  assert.equal(swapped.days[1].stops[0].time, 545)
  assert.equal(swapped.days[1].stops[1].price, 25)
  assert.equal(swapped.days[1].stops[1].id, stops[0].id)
  assert.equal(costOf(apply('Set stop 2 to $12.50 per person')).activities, 25)
  assert.equal(costOf(apply('set stop 2 to $15 total')).activities, 15)
  assert.equal(parse('Set stop 1 to €9 per person').kind, 'question')
  assert.equal(parse('Set stop 1 to $9').kind, 'question')
  assert.ok(priceRequest('find a cheaper lunch'))
})
test('a lighter day protects personal, priced, must-see and pinned activities', () => {
  const stops = [...base.days[1].stops]
  stops[0] = { ...stops[0], time: 500 }
  stops[1] = { ...stops[1], price: 0 }
  stops[3] = { custom: 'Wedding', duration: 120 }
  const p = setDay(base, 1, stops)
  const next = apply('Make day 1 less busy', p)
  assert.deepEqual(next.days[1].stops, [stops[0], stops[1], stops[3]])
  assert.equal(
    parse('Make day 1 lighter', { ...p, profile: { ...profile, must: nameOf(stops[2]) } }).kind,
    'question',
  )
})
test('shortening a walk uses measured routes and preserves the set of stops', () => {
  const candidate = [1, 2, 3, 4, 5]
    .map((n) => parse('Reduce walking on day ' + n))
    .find((r) => r.kind === 'preview')
  assert.ok(candidate)
  const { focus, plan } = candidate
  assert.ok(schedule(plan, focus).meters < schedule(base, focus).meters)
  const ids = (p) => p.days[focus].stops.map((s) => s.id).sort()
  assert.deepEqual(ids(plan), ids(base))
  for (const n of [1, 2, 3, 4, 5]) if (n !== focus) assert.equal(plan.days[n], base.days[n])
})
test('invalid, ambiguous and multi-part commands cannot generate an automatic edit', () => {
  for (const text of [
    'move stop 1 to day 0',
    'remove stop 2 on day 6',
    'move stop 2 to 25:00',
    'make stop 2 2000 minutes',
    'remove stop 90',
  ])
    assert.equal(parse(text).kind, 'question', text)
  assert.ok(multipleEdits('Remove stop 1 and then add a café'))
  assert.equal(localIntent('Remove stop 2 and replace stop 3 with a café'), undefined)
  assert.equal(parseTime('12:30 am'), 30)
  assert.equal(parseTime('3:79 PM'), undefined)
  assert.equal(parseDay('Tuesday', profile, 2), 2)
  assert.equal(parseDay('Tuesday', { ...profile, days: 12 }, 2), undefined)
  assert.equal(parseDay('tomorrow', profile, 4, '2028-02-29'), 3)
  assert.equal(parseDay('tomorrow', { ...profile, start: 'Flexible' }, 4), 5)
  assert.ok(parse('move stop 1 to 11:59 pm').warnings.some((s) => s.includes('midnight')))
})
const text = 'Could you bump the second stop to day 3 at 4 pm?'
const edit = { edit: true, text }
const intent = { action: 'move', target: 'second stop', to: 'day 3', time: '4 pm', value: '', day: '' }
const env = {
  AI_FREE_ONLY: 'true',
  GROQ_API_KEY: 'fixture',
  CF_AI_ACCOUNT_ID: 'a'.repeat(32),
  CF_AI_TOKEN: 'fixture',
}
const post = (data) =>
  new Request(sandboxOrigin + askPath, {
    method: 'POST',
    headers: { Origin: sandboxOrigin, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
const answer = (data) => Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] })
test('model output must quote this message, never an invented place, hidden field or full trip', () => {
  assert.ok(validIntent(intent, text))
  for (const bad of [
    { ...intent, day: 'day 9' },
    { ...intent, time: '2 pm' },
    { ...intent, plan: base },
    { ...intent, target: 'way/1234' },
    { ...intent, action: 'rewrite' },
    { ...intent, value: 'stop' },
  ])
    assert.equal(validIntent(bad, text), false)
  for (const bad of [
    { ...edit, text: 'my passport' },
    { ...edit, notes: 'oops' },
    { ...edit, text: 'me@example.com' },
    { ...edit, text: 'x'.repeat(601) },
  ])
    assert.equal(validEditRequest(bad), false)
})
test('only identical destination duplicates in model replies can be discarded', () => {
  assert.deepEqual(providerIntent({ ...intent, value: intent.to }, text), intent)
  assert.equal(providerIntent({ ...intent, value: 'second stop' }, text), undefined)
  assert.equal(providerIntent({ ...intent, value: intent.to, trip: {} }, text), undefined)
  assert.equal(providerIntent({ ...intent, to: 'day 9', value: 'day 9' }, text), undefined)
})
test('edits share the free-only Worker budget and fall back on invalid provider output', async () => {
  const calls = []
  const worker = makeWorker(async (_, init) => {
    const body = JSON.parse(init.body)
    calls.push(body)
    return answer(calls.length === 1 ? { ...intent, day: 'day 5' } : intent)
  })
  assert.equal((await worker.fetch(post({ ...edit, plan: 'private' }), env)).status, 400)
  assert.equal((await worker.fetch(post(edit), { ...env, AI_FREE_ONLY: 'false' })).status, 503)
  assert.deepEqual(await (await worker.fetch(post(edit), env)).json(), {
    intent,
    provider: 'Cloudflare',
  })
  assert.equal((await worker.fetch(post(edit), env)).status, 429)
  assert.equal(calls.length, 2)
  for (const body of calls) {
    assert.deepEqual(JSON.parse(body.messages[1].content), edit)
    assert.equal(body.response_format.json_schema.name, 'itinerary_edit')
  }
})
