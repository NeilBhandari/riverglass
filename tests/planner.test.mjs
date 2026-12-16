import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextTopic, mergeTrip, interpret, endDate } from '../src/preferences.ts'
import { validTrip } from '../shared/profile.ts'
import { updateSettings } from '../scripts/setup-ai.mjs'
const read = (s, topic = 'intro', prior = {}) => interpret(s, topic, prior, '2026-12-16')
test('free text combines trip preferences, then asks only for missing details', () => {
  let { change: p } = read(
    "Plan a romantic three-day Chicago trip for two people with an $800 budget excluding flights. We'd like an architecture cruise, interesting restaurants, a downtown hotel and some activities that aren't overly touristy.",
  )
  assert.ok(validTrip(p))
  assert.equal(p.budget, 800)
  assert.equal(p.currency, 'USD')
  assert.equal(p.flights, false)
  assert.equal(p.lodging, undefined)
  assert.equal(p.hotel, 'downtown hotel')
  assert.equal(p.days, 3)
  assert.equal(p.travelers, 2)
  assert.equal(p.avoid, 'Tourist traps')
  for (const t of ['Romance', 'Architecture', 'Food', 'River cruises', 'Local spots'])
    assert.ok(p.interests.includes(t), t)
  for (const [q, value] of [
    ['start', 'May 17, 2027'],
    ['scope', 'yes'],
    ['pace', 'relaxed'],
    ['travel', 'transit and short walks'],
    ['notes', 'none'],
  ]) {
    assert.equal(nextTopic(p), q)
    p = mergeTrip(p, read(value, q, p).change)
  }
  assert.equal(nextTopic(p), 'review')
  assert.equal(endDate(p), '2027-05-19')
  assert.equal(p.lodging, true)
  assert.equal(p.transport, 'Public transit')
})
test('dates, nights, counts, corrections and group budget', () => {
  const a = read(
    'March 3-6 for 2 adults and 1 child, €350 per person, including hotel and excluding flights.',
  ).change
  assert.equal(a.days, 4)
  assert.equal(a.start, '2027-03-03')
  assert.equal(a.travelers, 3)
  assert.equal(a.budget, 1050)
  assert.equal(a.currency, 'EUR')
  assert.equal(a.flights, false)
  assert.equal(a.lodging, true)
  assert.equal(read('two nights for 2 people').change.days, 3)
  assert.equal(read('just me', 'travelers').change.travelers, 1)
  assert.equal(read('4/20/2027', 'start').change.start, '2027-04-20')
  const b = mergeTrip(a, { days: 1, budget: 'Flexible' })
  assert.equal(b.lodging, undefined)
  assert.equal(b.flights, undefined)
  assert.equal(b.currency, undefined)
  assert.equal(
    mergeTrip({ interests: ['Food'] }, { interests: ['Architecture'] }, true).interests[0],
    'Architecture',
  )
})
test('bad inputs need clarification and unexpected fields are rejected', () => {
  for (const input of [
    '0 days',
    '31 travelers',
    'December 1, 2020',
    'a budget of 0',
    '$500 per night',
    '3 days from April 1-7',
    'a'.repeat(601),
  ])
    assert.ok(read(input).warning, input)
  for (const bad of [
    [],
    { days: -1 },
    { start: '2027-02-31' },
    { notes: '<a>' },
    { travelers: 100 },
    { key: 'example' },
  ])
    assert.equal(validTrip(bad), false)
})
test('local setup leaves hotel settings and unchanged providers untouched', () => {
  const key = 'gsk_' + 'T'.repeat(30)
  const settings = updateSettings('LITEAPI_SANDBOX_KEY=test\nAI_FREE_ONLY=false\n', key, '', '')
  assert.ok(settings.includes('LITEAPI_SANDBOX_KEY=test'))
  assert.doesNotMatch(settings, /false/)
  assert.ok(updateSettings(settings, '', 'a'.repeat(32), 't'.repeat(32)).includes(key))
  assert.throws(() => updateSettings(settings, key + '\nINJECT=1', '', ''))
})
