import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { decode } from '../worker/ai.ts'
import { interpret, mergeTrip } from '../src/preferences.ts'
import { installGuide } from '../src/guide.ts'
import { themeMatcher, eligible } from '../src/theme.ts'
import { additions } from '../src/venues.ts'
import city from '../src/data/citywide.json' with { type: 'json' }
import core from '../src/data/chicago.json' with { type: 'json' }
import { validTrip } from '../shared/profile.ts'
import { getItem } from '../src/discovery.ts'
import { makeWorker } from '../worker/index.ts'
import { sandboxOrigin } from '../shared/stay.ts'
installGuide(readFileSync('public/riverglass-city/' + city.guide))
const list = [
  ...core.places.map((p) => getItem(p.id)),
  ...city.places.map(([id, name, kind, x, y]) => ({ id, name, kind, place: {}, point: [x, y] })),
]
const prompt = 'I want a trip for cat lovers'
const today = '2026-12-17'
const read = (text, ...rows) =>
  decode({ fields: rows.map(([name, value]) => ({ name, value })) }, text, today)
test('normalize compound labels, retain valid fields and reject unsafe payloads', () => {
  assert.deepEqual(
    read(
      prompt,
      ['days', '4'],
      ['travelers', '2'],
      ['interests', 'Other idea'],
      ['interests', 'Architecture, food and Art & Museums'],
    ),
    { days: 4, travelers: 2, interests: ['Architecture', 'Food', 'Art & museums'] },
  )
  assert.equal(read(prompt, ['interests', '<script>']), null)
  assert.equal(read(prompt, ['must', 'invented']), null)
  assert.equal(read(prompt, ['search', 'cats'], ['unknown', 'thing']), null)
  assert.deepEqual(read(prompt, ['theme', 'invented'], ['search', 'planetarium']), {})
  assert.equal(validTrip({ searches: ['unprompted'] }), false)
  assert.equal(validTrip({ theme: 'cat lovers', searches: ['https://example.com'] }), false)
})
test('the provider can relate an open-ended idea to a real place without claiming an invented venue', () => {
  const prefs = read(
    'Plan a trip for space nerds',
    ['theme', 'space nerds'],
    ['search', 'planetarium'],
    ['search', 'Mars Station 735'],
    ['search', 'https://example.com'],
  )
  assert.deepEqual(prefs.searches, ['planetarium', 'mars station 735'])
  const score = themeMatcher(prefs)
  assert.equal(
    list.filter((i) => score(i) > 0).some((i) => /Adler Planetarium/i.test(i.name)),
    true,
  )
  const changed = mergeTrip(prefs, { interests: ['Food'] }, true)
  assert.equal(changed.theme, undefined)
  assert.equal(changed.searches, undefined)
})
test('cat experiences have priority over animal names on unrelated businesses, including on device', () => {
  for (const text of [prompt, 'a cat-themed weekend', 'I love cats', 'Cat lovers']) {
    const prefs = interpret(text, 'intro').change
    assert.ok(prefs.theme)
    const score = themeMatcher(prefs)
    const picks = list.filter((i) => score(i) > 0).sort((a, b) => score(b) - score(a))
    assert.deepEqual(
      new Set(picks.slice(0, 2).map((i) => i.id)),
      new Set(['way/210326664', 'node/11167197705']),
    )
    assert.ok(picks.some((i) => i.name === 'Lincoln Park Zoo'))
    assert.ok(!picks.some((i) => /Coffee Cats|Kaiser Tiger|Sea Lion/.test(i.name)))
  }
  const tree = list.find((i) => i.id === 'node/11167197705')
  assert.equal(eligible(tree, { travelers: 5 }), false)
  assert.equal(eligible(tree, { travelers: 2 }, 1), false)
  assert.equal(eligible(tree, { travelers: 2 }, 3), true)
  assert.equal(themeMatcher({ theme: 'cats', avoid: 'zoos' })(getItem('relation/5328430')), 0)
  assert.equal(interpret("I don't want cats", 'intro').change.theme, undefined)
})
test('supplemental listings use visitor constraints and evidence for different interests', () => {
  const [paper, reading] = additions.map((place) => ({ ...place, place, kind: place.type }))
  const cats = themeMatcher({ theme: 'cat lovers' })
  assert.ok(cats(paper) && cats(reading))
  assert.ok(themeMatcher({ theme: 'stationery lovers' })(paper) > cats(paper))
  assert.ok(themeMatcher({ theme: 'book lovers' })(reading) > cats(reading))
  assert.equal(eligible(reading, { travelers: 4 }), false)
  assert.equal(eligible(paper, {}, 2), false)
  assert.equal(eligible(paper, {}, 6), true)
  assert.equal(themeMatcher({ theme: 'cat lovers', avoid: 'shelters' })(reading), 0)
})
test('a request for clarification does not disable the next AI answer', async () => {
  let now = 0,
    calls = 0
  const handler = makeWorker(
    async () =>
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({ fields: ++calls === 1 ? [] : [{ name: 'days', value: '3' }] }),
            },
          },
        ],
      }),
    () => now,
  )
  const send = (text) =>
    handler.fetch(
      new Request(sandboxOrigin + '/api/preferences', {
        method: 'POST',
        headers: { origin: sandboxOrigin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, today, topic: 'intro' }),
      }),
      { GROQ_API_KEY: 'fixture', AI_FREE_ONLY: 'true' },
    )
  assert.equal((await (await send('Help me plan')).json()).clarify, true)
  now += 7000
  assert.equal((await (await send('Three days')).json()).change.days, 3)
  assert.equal(calls, 2)
})
