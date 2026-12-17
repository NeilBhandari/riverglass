import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { gzipSync, gunzipSync } from 'node:zlib'
import areas from '../src/data/areas.json' with { type: 'json' }
import city from '../src/data/citywide.json' with { type: 'json' }

// Exercise the same outer points as the streamed build, with no network or GPU.
globalThis.__CITY_PACK__ = gzipSync(JSON.stringify(city)).toString('base64')
const {
  browsable,
  installGuide,
  installInSlices,
  areaOf,
  within,
  features,
  typeOf,
  foodTypes,
  sectionOf,
} = await import('../src/guide.ts')
const bytes = readFileSync('public/riverglass-city/' + city.guide)
const rows = JSON.parse(gunzipSync(bytes))
await installInSlices(bytes)
const { routedIds } = await import('../src/pedestrian.ts')
const centralIds = new Set(routedIds)
routedIds.push(...city.places.map((r) => r[0]).filter((id) => !centralIds.has(id)))
const { getItem, searchIds, distance } = await import('../src/discovery.ts')
const { venueInfo, venueKey, requestedTags, hasTag, matchesFilter } = await import('../src/venueInfo.ts')
const { createPlan, validPlan, schedule } = await import('../src/itinerary.ts')
const { interpret } = await import('../src/preferences.ts')
const { eligible } = await import('../src/theme.ts')
const { requestsFor, ideasFor } = await import('../src/traveler.ts')
const { resolveEdit } = await import('../src/edits.ts')
const { localIntent } = await import('../src/editLanguage.ts')
const { storyParts } = await import('../src/story.ts')
const { storyRequest } = await import('../shared/story.ts')
const { blank, backup, importTrip } = await import('../src/trips.ts')
const { shareTrip } = await import('../src/sharing.ts')
const { windows } = await import('../src/hours.ts')
const base = {
  days: 3,
  start: '2027-05-04',
  travelers: 4,
  hotel: 'Already arranged',
  interests: ['Family fun'],
  walking: 'Flexible',
  budget: 'Flexible',
  pace: 'Balanced',
  transport: 'Flexible',
  notes: 'None',
}
const group = {
  ...base,
  wishes: [
    { who: 'daughter', theme: 'murals in Pilsen', when: 1 },
    { who: 'daughter', theme: 'libraries' },
    { who: 'son', theme: 'boxing' },
  ],
}
const plan = createPlan(group)
const ids = Object.keys(rows)
test('every community has a sourced park and new visitor listings, loaded on demand', () => {
  const parks = ids.filter((id) => venueInfo(id)?.source === 'Chicago Park District')
  assert.deepEqual(new Set(parks.map((id) => areaOf(getItem(id)))), new Set(Object.keys(areas)))
  assert.ok(parks.length >= 550)
  assert.ok(bytes.byteLength < 425000)
  const libraries = ids.filter((id) => venueInfo(id)?.source === 'Chicago Public Library')
  assert.equal(libraries.length, 81)
  assert.equal(libraries.filter((id) => getItem(id).name.includes('Harold Washington')).length, 1)
  assert.ok(libraries.every((id) => windows(id, 1)?.length))
  assert.ok(ids.filter((k) => k.startsWith('poi/mural/')).length >= 400)
  assert.ok(ids.filter((k) => k.startsWith('poi/landmark/')).length >= 220)
  for (const id of ids) {
    const source = venueInfo(id)?.url
    if (!source) continue
    assert.match(
      source,
      /^https:\/\/(www\.chipublib\.org|www\.chicagoparkdistrict\.com|data\.cityofchicago\.org)\//,
    )
    assert.ok(sectionOf(getItem(id)) && browsable(getItem(id)), id)
  }
})
test('invalid directory updates leave previously loaded features and points intact', () => {
  const park = getItem('way/231388084')
  assert.ok(matchesFilter(park, typeOf(park), 'Playground'))
  assert.throws(() =>
    installGuide(
      gzipSync(
        JSON.stringify({
          'poi/mural/123': ['Loop', 'mural', '', '', '', 'Bad pin', '0', '0', 'mural:123'],
        }),
      ),
    ),
  )
  assert.equal(areaOf(park), 'Burnside')
  assert.match(features(park), /Basketball/)
  assert.ok(searchIds('playground').includes(park.id))
})
test('compound meal requests use the same restaurant and group restrictions', () => {
  const profile = {
    ...base,
    ...interpret('One day with Ethiopian food and outdoor seating', 'intro').change,
  }
  const day = createPlan(profile).days[1].stops.map((s) => getItem(s.id))
  const dining = day.find((i) => hasTag(i, 'Outdoor seating') && /ethiopian/i.test(features(i)))
  assert.ok(dining)
  assert.ok(day.every((i) => distance(dining.point, i.point) < 3000))
  const edit = resolveEdit(
    { ...plan, days: {} },
    1,
    localIntent('Add a vegan restaurant with outdoor seating for dinner'),
  )
  assert.ok(edit.options.length >= 2)
  for (const { pick } of edit.options) {
    const item = getItem(pick.id)
    assert.ok(foodTypes.has(item.kind) && hasTag(item, 'Vegan') && hasTag(item, 'Outdoor seating'))
  }
  assert.deepEqual(requestedTags('vegetarian and gluten free'), ['Vegetarian', 'Gluten-free'])
  const limited = getItem('node/12124515257')
  assert.equal(eligible(limited, { access: 'wheelchair' }), false)
  assert.equal(matchesFilter(limited, typeOf(limited), 'Wheelchair access'), false)
  assert.equal(matchesFilter(limited, typeOf(limited), 'Vegan'), true)
  assert.equal(eligible(limited, { diet: 'Kosher' }), false)
  const miss = resolveEdit(plan, 1, localIntent('Add a vegan restaurant in Burnside for dinner'))
  assert.match(miss.message, /verify Vegan in Burnside/)
})
test('area, timing and separate turns for each traveler survive scheduling', () => {
  assert.ok(validPlan(plan))
  const covered = requestsFor(plan)
  assert.deepEqual(
    covered.map((x) => x.visit?.day),
    [1, 3, 2],
  )
  assert.ok(within(covered[0].visit.item, 'Pilsen'))
  const keys = Object.values(plan.days).flatMap((d) => d.stops.map((s) => venueKey(getItem(s.id))))
  assert.equal(keys.length, new Set(keys).size)
  assert.equal(venueKey({ name: 'The Paper & Ink, LLC' }), venueKey({ name: 'Paper and Ink' }))
  const local = createPlan({
    ...base,
    ...interpret('One day in Burnside for playgrounds', 'intro').change,
  })
  const day = local.days[1].stops.map((s) => getItem(s.id))
  assert.ok(day.some((i) => i.name === 'Burnside Park'))
  assert.ok(day.every((i) => distance(getItem('way/231388084').point, i.point) < 3600))
})
test('individual ideas respect days, avoid repeats, leave the plan unchanged and cancel', async () => {
  const before = JSON.stringify(plan)
  const signal = new AbortController().signal
  const list = await ideasFor(plan, group.wishes[0], 2, signal)
  assert.ok(list.choices.length > 0 && list.choices.length <= 3)
  for (const c of list.choices) {
    assert.equal(c.day, 1)
    assert.ok(within(getItem(c.id), 'Pilsen'))
    assert.ok(!before.includes('"' + c.id + '"'))
  }
  assert.equal(JSON.stringify(plan), before)
  assert.equal(await ideasFor(plan, group.wishes[0], 3, AbortSignal.abort()), undefined)
  assert.match((await ideasFor(plan, { theme: 'drums', when: 5 }, 2, signal)).message, /No day/)
  assert.match(
    (await ideasFor(plan, { theme: 'dragons on unicycles' }, 2, signal)).message,
    /couldn’t match/,
  )
})
test('explanation can acknowledge unplaced interests without sending private constraints', () => {
  const profile = {
    ...group,
    access: 'wheelchair',
    diet: 'vegan',
    notes: 'private notes',
    wishes: [{ who: 'friend', theme: 'dragons on unicycles' }],
  }
  const { pages } = storyParts({ ...plan, profile })
  const body = pages[0].body
  assert.deepEqual(body.unplaced, ['dragons on unicycles'])
  assert.ok(storyRequest(body))
  assert.ok(!storyRequest({ ...body, unplaced: ['wheelchair'] }))
  assert.ok(!storyRequest({ ...body, unplaced: ['cats'], secret: 'extra' }))
  assert.doesNotMatch(JSON.stringify(body), /wheelchair|vegan|private notes/i)
  assert.ok(new TextEncoder().encode(JSON.stringify(body)).length <= 3890)
})
test('a relocated venue is hidden but its historical pin still works in saved trips', () => {
  const id = 'node/10958109386',
    item = getItem(id)
  assert.ok(item)
  assert.ok(!searchIds('Pritzker Military').includes(id))
  assert.equal(sectionOf(item), undefined)
  assert.equal(eligible(item, base), false)
  assert.equal(windows(id, 2), undefined)
  const saved = { ...plan, days: { 1: { stops: [{ id, duration: 45 }] } } }
  assert.ok(schedule(saved, 1, () => undefined).stops[0].warnings.some((w) => w.includes('moved')))
})
test('new civic pins survive private backup and public copies', () => {
  const id = 'poi/mural/19078'
  const source = { ...plan, days: { 1: { stops: [{ id, duration: 20 }] } } }
  const copy = importTrip(backup({ ...blank(), profile: source.profile, plan: source }))
  assert.equal(copy.plan.days[1].stops[0].id, id)
  assert.equal(shareTrip(source, 'https://example.com/').item.plan.days[1].stops[0].id, id)
})
