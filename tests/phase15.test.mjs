import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { installGuide } from '../src/guide.ts'
import city from '../src/data/citywide.json' with { type: 'json' }
import { getItem, searchIds } from '../src/discovery.ts'
import { visitors } from '../src/visitor.ts'
import { seasonalMismatch, eligible, themeMatcher, bookingFit } from '../src/theme.ts'
import { fit, windows, visitHours } from '../src/hours.ts'
import { interpret } from '../src/preferences.ts'
import { createPlan, validPlan, setDay, schedule, nameOf } from '../src/itinerary.ts'
import { resolveEdit } from '../src/edits.ts'
import { localIntent } from '../src/editLanguage.ts'
import { runEdits } from '../src/requests.ts'
import { shareTrip } from '../src/sharing.ts'
import { blank, backup, importTrip } from '../src/trips.ts'
import { travelWindow, readTravel } from '../src/travel.ts'
import { validTrip } from '../shared/profile.ts'
import { reviewPlan } from '../src/review.ts'
import { forecast } from '../src/budget.ts'
import { nearbyOptions, alternatives } from '../src/suggestions.ts'

installGuide(readFileSync('public/riverglass-city/' + city.guide))
const p = {
  days: 3,
  start: '2028-05-02',
  travelers: 4,
  hotel: 'Already arranged',
  interests: ['Family fun'],
  walking: 'Flexible',
  budget: 'Flexible',
  pace: 'Balanced',
  transport: 'Flexible',
  notes: 'None',
}
const summer = createPlan(p)
const cindy = 'node/8561339618',
  raised = 'node/6300569033',
  cantina = 'way/73747639'
test('each new sourced record is mapped, uses HTTPS and has readable service hours where provided', () => {
  for (const [id, f] of Object.entries(visitors)) {
    assert.ok(getItem(id)?.place || [...city.places, ...city.nearby].some((row) => row[0] === id), id)
    assert.equal(new URL(f.site).protocol, 'https:')
    if (f.hours) assert.ok(windows(id, undefined)?.length, id)
    if (f.kitchen) assert.ok(windows(id, undefined, true)?.length, id)
  }
  assert.equal(eligible(getItem(raised), { travel: { youngest: 20 } }), false)
  assert.equal(eligible(getItem(raised), { travel: { youngest: 21 } }), true)
  assert.equal(eligible(getItem(cindy), p), true)
  assert.equal(fit(windows(raised, 3), 21 * 60, 75), 1260)
  assert.equal(fit(windows(raised, 3, true), 21 * 60, 75), undefined)
})
test('the city guide checks the rink season and adults-only hours', () => {
  const rink = { id: 'way/764578897' }
  assert.ok(seasonalMismatch(rink, p, 1, ''))
  assert.ok(!seasonalMismatch(rink, { ...p, start: '2027-01-01' }, 1, ''))
  assert.ok(seasonalMismatch(rink, { ...p, start: '2027-01-31' }, 2, ''))
  const id = 'node/11819974912'
  assert.equal(fit(visitHours(id, 3, p), 540, 60), 720)
  assert.equal(fit(visitHours(id, 3, p), 1150, 60), undefined)
  assert.equal(fit(visitHours(id, 3, { travel: { youngest: 22 } }), 1150, 60), 1150)
})
test('season, service and the youngest traveler matter when comparing dinner options', () => {
  const choose = (source) =>
    resolveEdit(setDay(source, 1, []), 1, localIntent('Add a nice rooftop bar for dinner'))
  const choices = choose({ ...summer, days: {} })
  assert.equal(choices.options[0].pick.id, cindy)
  const repeat = choose({ ...summer, days: { 2: { stops: [{ id: cindy, duration: 75 }] } } })
  assert.equal(repeat.options[0].pick.id, cantina)
  assert.match(repeat.options[1].detail, /Already in trip/)
  assert.ok(choices.options.some((x) => x.pick.id === cantina))
  assert.ok(!choices.options.some((x) => x.pick.id === raised))
  assert.match(choices.options[0].detail, /All ages/)
  const winter = choose({ ...summer, profile: { ...p, start: '2028-02-16' } })
  assert.equal(winter.kind, 'preview')
  assert.equal(winter.plan.days[1].stops[0].id, cindy)
  const adult = choose({ ...summer, profile: { ...p, travel: { youngest: 26 } } })
  assert.ok(adult.options.some((x) => x.pick.id === raised))
})
test('search and planning work with reordered concepts and interests across different venue types', () => {
  for (const [phrase, id] of [
    ['I love graphic novels and vintage comics', 'poi/node/2339794299'],
    ['fans of strategy and tabletop games', 'poi/node/1490113557'],
    ['I love ocean conservation', 'relation/17430414'],
    ['a trip for stargazing enthusiasts', 'way/24825591'],
    ['I love quirky designer plush collectibles', 'poi/node/10013419824'],
    ['I love vinyl records', 'poi/node/2819285778'],
    ['a trip for vintage camera lovers', 'poi/node/7832587077'],
  ]) {
    const change = interpret(phrase, 'intro').change
    assert.ok(themeMatcher(change)(getItem(id)) > 0, phrase)
    assert.ok(searchIds(phrase).includes(id), phrase)
  }
  assert.equal(
    themeMatcher({ theme: 'vintage camera', avoid: 'camera' })(getItem('poi/node/7832587077')),
    0,
  )
  assert.equal(themeMatcher({ theme: 'invented moon cheese' })(getItem('way/24825591')), 0)
})
test('arrival and departure override relative dates and keep travel-only days clear', () => {
  const description =
    'My daughter loves cute things, my son loves boxing, and my wife wants rooftop dinners. We’re staying four days, arriving Tuesday afternoon and leaving Friday morning.'
  const change = interpret(description, 'intro', {}, '2026-12-17').change
  assert.equal(change.start, '2026-12-22')
  assert.equal(change.days, 4)
  assert.deepEqual(change.travel, { arrival: 840, departure: 600 })
  const plan = createPlan({ ...p, ...change })
  const days = [1, 2, 3, 4].map((n) => schedule(plan, n))
  assert.ok(days[0].stops.length && days[0].stops.length <= 2)
  assert.ok(days[0].stops[0].time >= 900)
  const stops = days.flatMap((d) => d.stops)
  assert.ok(stops.some((s) => /boxing/i.test(nameOf(s.stop))))
  assert.ok(stops.some((s) => s.stop.id === cindy && s.time >= 1080))
  assert.ok(stops.every((s) => !s.warnings.length))
  assert.equal(days[3].stops.length, 0)
  assert.ok(!reviewPlan(plan, 1, days[0]).tips.some((t) => t.key === 'empty'))
})
test('split stays, flexible finishes and typed clocks keep their own limits', () => {
  const travel = readTravel('We land at 1:15 pm, check in at 3 pm, depart at 4 pm. Youngest is 11.')
  assert.deepEqual(travel, { arrival: 795, checkIn: 900, departure: 960, youngest: 11 })
  const profile = { ...p, days: 4, travel }
  const stays = [{ from: 1 }, { from: 3 }]
  assert.equal(travelWindow(profile, 1, stays).start, 930)
  assert.equal(travelWindow(profile, 2, stays).start, 540)
  assert.equal(travelWindow(profile, 3, stays).start, 930)
  assert.equal(travelWindow(profile, 4, stays).end, 900)
  assert.equal(travelWindow(profile, 4, stays).flex, 0)
  for (const bad of [
    { youngest: -1 },
    { arrival: 1440 },
    { departure: 1.2 },
    { transfer: 999 },
    { secret: 'x' },
    null,
  ])
    assert.equal(validTrip({ ...p, travel: bad }), false)
})
test('memory survives backup, follows a visit when its position changes and stays out of public shares', () => {
  const profile = { ...p, travel: { youngest: 10, arrival: 900 } }
  const plan = { ...summer, profile, memory: { day: 1, index: 1 } }
  const copy = importTrip(backup({ ...blank(), plan, profile })).plan
  assert.deepEqual(copy.memory, plan.memory)
  const proposal = runEdits({ source: copy, day: 2 }, [{ intent: localIntent('Make it 38 minutes') }])
  assert.equal(proposal.plan.days[1].stops[1].duration, 38)
  assert.equal(setDay(copy, 1, copy.days[1].stops.slice(1)).memory.index, 0)
  assert.equal(setDay(copy, 1, []).memory, undefined)
  const share = shareTrip(copy, 'https://example.com/').item.plan
  assert.equal(share.memory, undefined)
  assert.equal(share.profile.travel, undefined)
  for (const memory of [
    null,
    { day: 2, index: -1 },
    { day: 0, index: 1 },
    { day: 1, index: 1, text: 'raw history' },
    { day: 1, index: 9999 },
  ])
    assert.equal(validPlan({ ...plan, memory }), false)
})
test('free general admission skips the visit allowance while explicit expenses still count', () => {
  const id = 'relation/5328430'
  const cheap = { ...p, budget: 100 }
  assert.ok(bookingFit(getItem(id), cheap) > bookingFit(getItem(id), p))
  const day = { ...summer, profile: { ...p, days: 1 }, days: { 1: { stops: [{ id, duration: 60 }] } } }
  const settings = { meal: 20, visit: 30, night: 100, ride: 0 }
  assert.equal(forecast(day, 1, settings).day, 0)
  day.days[1].stops[0].price = 19
  assert.equal(forecast(day, 1, settings).day, 19)
})
test('incremental comparison has the same ranking and can be canceled on mobile', async () => {
  const args = [summer, 1, 0, 720]
  const controller = new AbortController()
  const options = await nearbyOptions(controller.signal, ...args)
  assert.deepEqual(options, alternatives(...args))
  controller.abort()
  assert.equal(await nearbyOptions(controller.signal, ...args), undefined)
})
