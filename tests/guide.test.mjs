import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import manifest from '../src/data/citywide.json' with { type: 'json' }
import areas from '../src/data/areas.json' with { type: 'json' }
import central from '../src/data/chicago.json' with { type: 'json' }
import { areaNames, centers } from '../shared/areas.ts'
import {
  installGuide,
  areaOf,
  matching,
  preferences,
  sectionOf,
  within,
  serves,
  themed,
} from '../src/guide.ts'
import { interpret } from '../src/preferences.ts'
import { makeWorker } from '../worker/index.ts'
import { initialStay, sandboxOrigin, ratesPath, stayValid } from '../shared/stay.ts'

const bytes = readFileSync('public/riverglass-city/' + manifest.guide)
installGuide(bytes)
const items = [
  ...central.places.map((p) => ({ ...p, kind: p.type, place: p })),
  ...manifest.places.map(([id, name, kind, x, y]) => ({ id, name, kind, point: [x, y], place: {} })),
]
test('guide is content-addressed and includes all community areas and four sections', () => {
  assert.ok(
    manifest.guide.endsWith(createHash('sha256').update(bytes).digest('hex').slice(0, 16) + '.bin'),
  )
  assert.equal(new Set(items.map((i) => i.id)).size, items.length)
  assert.equal(items.length, 6712)
  const sections = items.filter(sectionOf)
  assert.deepEqual(new Set(sections.map(areaOf).filter(Boolean)), new Set(Object.keys(areas)))
  assert.deepEqual(new Set(sections.map(sectionOf)), new Set(['Food', 'Sights', 'Stays', 'Experiences']))
  assert.equal(sections.filter((i) => sectionOf(i) === 'Stays').length, 223)
  for (const name of Object.keys(areas)) assert.ok(areaNames.includes(name))
})
test('cuisine, area and a music preference survive the questionnaire and narrow real options', () => {
  const text = 'Three days for two adults with Mexican food in Pilsen and jazz'
  const profile = interpret(text, 'intro').change
  const query = preferences(profile.interests.join(' '))
  assert.equal(query.area, 'Pilsen')
  assert.equal(query.food, 'mexican')
  assert.ok(query.themes.includes('jazz'))
  const lunch = matching('a Mexican restaurant in Pilsen'.toLowerCase(), items)
  assert.ok(lunch.length > 2)
  assert.ok(lunch.every((i) => within(i, 'Pilsen') && serves(i, 'mexican')))
  assert.equal(preferences('coffee in West Loop').area, 'West Loop')
  assert.equal(matching('jazz in west loop', items).length, 0)
  assert.ok(matching('jazz', items).every((i) => themed(i, 'jazz')))
  assert.ok(matching('jazz', items).some((i) => i.name === 'Jazz Showcase'))
  assert.ok(matching('hotel in hyde park', items, true).some((i) => i.name === 'Sophy Hotel'))
})
test('sandbox accepts named centers only, drops out-of-area quotes and distinguishes an absent key', async () => {
  const area = 'Hyde Park'
  const stay = { ...initialStay(), area }
  const request = () =>
    new Request(sandboxOrigin + ratesPath, {
      method: 'POST',
      headers: { Origin: sandboxOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify(stay),
    })
  const [longitude, latitude] = centers[area]
  for (const bad of ['__proto__', 'constructor', 'outside', 42, null])
    assert.equal(stayValid({ ...stay, area: bad }), false)
  assert.ok(stayValid(stay))
  let sent = 0
  const worker = makeWorker(async (_, init) => {
    const body = JSON.parse(init.body)
    assert.deepEqual([body.longitude, body.latitude, body.radius], [longitude, latitude, 1000])
    assert.equal('area' in body, false)
    sent++
    return Response.json({
      hotels: [
        { id: 'local', name: 'A', longitude, latitude },
        { id: 'far', name: 'B', longitude, latitude: latitude + 0.2 },
      ],
      data: ['local', 'far'].map((hotelId) => ({
        hotelId,
        roomTypes: [{ offerRetailRate: { currency: 'USD', amount: 120 } }],
      })),
    })
  })
  assert.equal((await (await worker.fetch(request(), {})).json()).error, 'missing')
  assert.equal(sent, 0)
  const response = await worker.fetch(request(), { LITEAPI_SANDBOX_KEY: 'sand_' + crypto.randomUUID() })
  assert.deepEqual(
    (await response.json()).quotes.map((q) => q.id),
    ['local'],
  )
  assert.equal(sent, 1)
})
