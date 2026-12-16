import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  backup,
  blank,
  checkJourney,
  current,
  currentKey,
  duplicate,
  importTrip,
  legacyKey,
  listTrips,
  persist,
  removeTrip,
  tripPrefix,
} from '../src/trips.ts'
import { readLink, shareTrip } from '../src/sharing.ts'
import { chooseMode, createPlan, schedule, setDay } from '../src/itinerary.ts'
import { hotels } from '../src/discovery.ts'

function memory() {
  const store = new Map()
  return {
    get length() {
      return store.size
    },
    key: (i) => [...store.keys()][i],
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  }
}
const profile = {
  days: 5,
  start: '2028-04-11',
  travelers: 2,
  hotel: 'Split my stay',
  budget: 1579,
  currency: 'USD',
  flights: false,
  lodging: true,
  interests: ['Architecture'],
  pace: 'Balanced',
  transport: 'Walk',
  walking: 'Moderate walks',
  notes: 'Do not share',
  diet: 'Private info',
}
function journey() {
  let plan = createPlan(profile)
  plan.title = 'Private title'
  const a = plan.days[1].stops
  plan = setDay(plan, 1, [
    { ...a[0], price: 354.88, time: 670, perPerson: true },
    a[1],
    { custom: 'Secret address', duration: 20 },
    { id: hotels[0].id, duration: 35 },
  ])
  plan = chooseMode(plan, 1, schedule(plan, 1, () => undefined).connections[1].key, 'bike')
  return { ...blank(), profile, title: plan.title, plan, day: 2 }
}
test('migrate a legacy brief and selected day, leave data intact on quota errors', () => {
  const db = memory()
  db.setItem(legacyKey, JSON.stringify({ days: 4 }))
  const draft = current(db)
  assert.equal(draft.profile.days, 4)
  db.setItem(legacyKey, JSON.stringify({ version: 2, plan: journey().plan, day: 3 }))
  const old = current(db)
  assert.equal(old.day, 3)
  const write = db.setItem
  db.setItem = (k, v) => {
    if (k === currentKey) throw Error('quota')
    write(k, v)
  }
  assert.throws(() => persist(db, old), /quota/)
  assert.equal(db.length, 1)
  assert.equal(current(db).day, 3)
  db.setItem = write
  const migrated = persist(db, old)
  assert.equal(db.getItem(legacyKey), null)
  assert.equal(current(db).id, migrated.id)
  assert.equal(current(db).day, 3)
})
test('independent copies, stale writes, isolated unreadable entries and deletion', () => {
  const db = memory()
  const a = persist(db, journey())
  const b = persist(db, duplicate(a, 'Different trip'))
  const edited = persist(db, { ...a, day: 5 }, false)
  assert.equal(current(db).id, b.id)
  assert.equal(current(db).day, 2)
  assert.throws(() => persist(db, a), /another tab/)
  assert.throws(() => removeTrip(db, a), /another tab/)
  db.setItem(tripPrefix + 'broken', '!')
  const listed = listTrips(db)
  assert.equal(listed.unavailable, 1)
  assert.equal(listed.items.length, 2)
  removeTrip(db, edited)
  assert.throws(() => persist(db, edited), /another tab/)
  assert.equal(current(db).id, b.id)
  removeTrip(db, b)
  assert.equal(current(db), undefined)
})
test('private backup preserves split stays, prices, selected day, edited brief and route modes', () => {
  const a = journey()
  a.profile = { ...a.profile, days: 12 }
  const b = importTrip(backup(a))
  assert.notEqual(a.id, b.id)
  assert.equal(b.day, 2)
  assert.deepEqual(b.plan, JSON.parse(JSON.stringify(a.plan)))
  assert.equal(b.profile.days, 12)
  assert.equal(b.plan.profile.days, 5)
  assert.equal(b.plan.stays.length, 2)
  assert.ok(checkJourney(b))
})
test('reject bad files, unknown fields, forged identities, impossible days and missing map references', () => {
  const file = JSON.parse(backup(journey()))
  for (const mutate of [
    (t) => (t.id = 'bad'),
    (t) => (t.day = 0),
    (t) => (t.day = 6),
    (t) => (t.plan.days[1].stops[0].id = 'not-a-place'),
    (t) => (t.plan.days[1].stops[0].duration = 0),
    (t) => (t.plan.days[1].stops[0].data = '???'),
    (t) => (t.plan.days[1].modes = { foo: 'drive' }),
    (t) => (t.plan.stays[0].until = 18),
    (t) => (t.profile.extra = true),
    (t) => (t.title = '<i>'),
  ]) {
    const x = structuredClone(file)
    mutate(x.trip)
    assert.throws(() => importTrip(JSON.stringify(x)))
  }
  assert.throws(() => importTrip('{"__proto__":{"x":1}}'))
  assert.throws(() => importTrip('x'.repeat(5 * 1024 * 1024 + 1)))
})
test('link includes only listed stops, durations and modes, preserves website path, never private fields', () => {
  const a = journey()
  const shared = shareTrip(a.plan, 'https://example.test/riverglass?secret=1#old')
  assert.equal(shared.omitted, 2)
  assert.ok(shared.url.startsWith('https://example.test/riverglass#trip=1.'))
  const url = new URL(shared.url)
  const body = Buffer.from(url.hash.slice('#trip=1.'.length), 'base64url').toString('utf8')
  assert.doesNotMatch(body, /secret|private|1579|Do not share|354\.88|2028-04-11|Split my stay/i)
  for (const stay of a.plan.stays) assert.ok(!body.includes('"' + stay.id + '"'))
  const b = readLink(url.hash)
  assert.equal(b.plan.days[1].stops.length, 2)
  assert.deepEqual(b.plan.stays, [])
  assert.equal(b.plan.profile.start, 'Flexible')
  assert.equal(b.plan.days[1].stops[0].price, undefined)
  assert.equal(b.plan.days[1].stops[0].time, undefined)
  assert.equal(schedule(b.plan, 1, () => undefined).connections[1].mode, 'bike')
  assert.deepEqual(importTrip(backup(shared.item)).plan, b.plan)
  assert.equal(shareTrip(a.plan, 'file:///C:/Users/private/Chicago.html').url, '')
})
test('malformed links are never saved and long itineraries stay shareable as sparse files', () => {
  for (const invalid of [
    '#trip=2.abc',
    '#trip=1.__',
    '#trip=1.' + 'a'.repeat(8000),
    '#trip=1.' + btoa('[3,[[2,[["missing",20,null]]]]]'),
  ]) {
    assert.throws(() => readLink(invalid))
  }
  const a = journey()
  const long = { ...a.plan, profile: { ...a.profile, days: 100000, start: 'Flexible' }, days: {} }
  for (let d = 1; d < 100; d++) long.days[d] = a.plan.days[1]
  long.days[100000] = a.plan.days[1]
  const result = shareTrip(long, 'https://example.test/')
  assert.equal(result.url, '')
  const copy = importTrip(backup(result.item))
  assert.equal(copy.plan.days[100000].stops.length, 2)
  assert.equal(Object.keys(copy.plan.days).length, 100)
})
