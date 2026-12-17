import type { Intent } from '../shared/edits.ts'
import { getItem, hotels, landmarkNames, distance, type Item } from './discovery.ts'
import { offsetMinutes, parseDay, parseDuration, parseTime, stopNumber } from './editLanguage.ts'
import {
  category,
  clock,
  cash,
  costOf,
  nameOf,
  putStay,
  schedule,
  setDay,
  stayOn,
  timeFor,
  validPlan,
  type Plan,
  type Activity,
} from './itinerary.ts'
import { cutoff } from '../shared/timing.ts'
import { fit, weekday, visitHours } from './hours.ts'
import { dayTiming } from './optimize.ts'
import {
  matching,
  summary,
  preferences,
  street,
  foodTypes,
  treats,
  within,
  fold,
  cuisinePhrase,
} from './guide.ts'
import { retiredSites } from './visitor.ts'
import { requestedTags, withoutTags, hasAll, venueKey, venueInfo } from './venueInfo.ts'
import { extraPlaces } from './cityData.ts'
import { themeMatcher, fact, eligible, seasonalMismatch, withChildren, bookingFit } from './theme.ts'
import { conflictCount, interestsFor } from './suggestions.ts'
import { routedIds } from './pedestrian.ts'

export type Reference = { day: number; index: number }
export type Choices = {
  near?: string
  sourceDay?: number
  index?: number
  second?: number
  id?: string
}
type Option = { label: string; detail?: string; pick: Choices }
export type Question = {
  unchanged?: boolean
  step?: number
  kind: 'question'
  message: string
  options: Option[]
}
export type Preview = {
  kind: 'preview'
  plan: Plan
  focus: number
  affected: number[]
  reference?: Reference
  steps?: { scope: string; title: string; before: string; after: string }[]
  title: string
  scope: string
  before: string
  after: string
  notes: string[]
  warnings: string[]
  hotel: boolean
}
export type Decision = Question | Preview
const ask = (message: string, options: Option[] = []): Question => ({
  kind: 'question',
  message,
  options,
})
const unchanged = (message: string): Question => ({ ...ask(message), unchanged: true })
const clean = (str: string) =>
  str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^(?:(?:the|a|an|our|my|another|new|different|nearby|some|at|for|to)\s+)+/, '')
const mapped = routedIds.map(getItem).filter((i) => i.kind !== 'hotel')
// Route lookups can re-run a preview several times. Reuse the normalized
// names while their city records are loaded, without retaining old guides.
const normalizedNames = new WeakMap<object, string>()
function placeName(item: Item) {
  const record = item.place ?? item
  const cached = normalizedNames.get(record)
  if (cached !== undefined) return cached
  const name = clean(item.name)
  normalizedNames.set(record, name)
  return name
}
function matchCategory(q: string) {
  if (/^(?:cafe|coffee|coffee (?:stop|shop|break)|espresso|breakfast|tea)$/.test(q)) return 'Café'
  if (/^(?:(?:lunch|dinner|food|brunch|meal|restaurant)(?: (?:spot|stop|place))?|place to eat)$/.test(q))
    return 'Restaurant'
  if (/^(?:park|outdoors|garden)$/i.test(q)) return 'Outdoors'
  if (/^(?:museum|art|art gallery|art museum|gallery|museums)$/.test(q)) return 'Art & museums'
  if (/^(?:sight|landmark|architecture|building|skyscraper)$/.test(q)) return 'Architecture'
  if (/^(?:music|live music|blues|jazz)$/.test(q)) return 'Live music'
  if (/^(?:shops?|shopping)$/.test(q)) return 'Shopping'
  if (/^(?:theater|theatre)$/.test(q)) return 'Theatre'
  if (/^(?:history|historic building)$/.test(q)) return 'History'
}
// Meals describe when to visit. Only the remaining words identify the place.
const meals = {
  breakfast: [8, 7, 10],
  brunch: [11, 10, 13],
  lunch: [12, 11, 14],
  dinner: [18, 17, 21],
  supper: [18, 17, 21],
}
type Meal = keyof typeof meals
export function mealIn(text: string) {
  return text.toLowerCase().match(/\b(breakfast|brunch|lunch|dinner|supper)\b/)?.[1] as Meal | undefined
}
function mealTime(p: Plan, n: number, meal: Meal, item: Item, duration: number, fixed?: number) {
  const open = visitHours(item.id, weekday(p.profile.start, n), p.profile, true, n)
  if (fixed !== undefined) return fit(open, fixed, duration, fixed + duration)
  const [target, start, end] = meals[meal].map((h) => h * 60)
  const timing = dayTiming(p, n)
  const latest = end + duration
  const earliest = Math.max(start, timing.start)
  const limit = Math.min(latest, cutoff(timing))
  // Check fixed events before suggesting a time. This is a local comparison
  // only. Route lookups run once a place has been selected for preview.
  const fixedStops = (p.days[n]?.stops ?? [])
    .filter((s) => s.time !== undefined)
    .sort((a, b) => a.time! - b.time!)
  const free = (from: number, until: number) => {
    let at = fit(open, from, duration, until)
    for (const s of fixedStops) {
      if (at === undefined || at + duration + timing.buffer <= s.time!) break
      const after = s.time! + s.duration + (s.waitAfter ?? 0) + timing.buffer
      if (at < after) at = fit(open, after, duration, until)
    }
    return at
  }
  // Prefer a meal inside the custom day. An out-of-window suggestion is
  // still reviewable, with the normal schedule warning before applying it.
  return (
    free(Math.max(earliest, target), limit) ??
    free(earliest, limit) ??
    free(target, latest) ??
    free(start, latest)
  )
}

function findPlace(
  p: Plan,
  n: number,
  raw: string,
  hotel: boolean,
  index: number,
  id?: string,
  when?: number,
  searches?: string[],
  near?: string,
): Question | Item {
  const original = landmarkNames(clean(raw)).replace(/^(?:hotel|stay) (?:in|near|at) /, '')
  const meal = hotel ? undefined : mealIn(original)
  const stops = p.days[n]?.stops ?? []
  const nearby =
    near ?? stops[index - 1]?.id ?? stops[index + 1]?.id ?? stayOn(p, n)?.id ?? stayOn(p, n - 1)?.id
  const used = new Set(
    Object.values(p.days).flatMap((d) =>
      d.stops.map((a) => (a.id ? venueKey(getItem(a.id)) : clean(nameOf(a)))),
    ),
  )
  const list = hotel
    ? hotels
    : [...mapped, ...Array.from(extraPlaces.keys(), getItem)].filter((i) => i.id !== stops[index]?.id)
  const needs = hotel ? [] : requestedTags(original)
  const exact = list.filter((i) => placeName(i) === original)
  const dow = weekday(p.profile.start, n)
  const allowed = (item: Item) =>
    hasAll(item, needs) &&
    eligible(item, p.profile, dow) &&
    !seasonalMismatch(item, p.profile, n, original)
  if (!hotel && exact.length && !exact.some(allowed)) {
    const moved = retiredSites.get(exact[0].id)
    if (moved) return ask(moved.reason)
    if (p.profile.diet || p.profile.access || needs.length)
      return ask(
        'I can’t confirm a fit for the group and date at ' +
          exact[0].name +
          '. Check its visitor details or try a different place.',
      )
    return ask('That visit conflicts with the date, age policy or group size. Try another place or day.')
  }
  const normalized = clean(
    original
      .replace(
        /\b(?:really|very|nice|great|good|lovely|amazing|best|popular|awesome|excellent|highly rated)\b/g,
        ' ',
      )
      .replace(/\b(?:for )?(?:breakfast|brunch|lunch|dinner|supper)(?: at)?\b/g, ' '),
  )
  const q = hotel
    ? original
    : meal && /^(?:place|spot|stop|somewhere)?$/.test(normalized)
      ? meal
      : normalized || original
  const { area, food, themes } = preferences(q)
  const focus = area
    ? clean(
        (' ' + q + ' ')
          .replace(' ' + fold(area) + ' ', ' ')
          .replace(/\b(?:in|near|around)(?: the)?\s*$/, ''),
      )
    : q
  const description = needs.length ? withoutTags(focus) : focus
  const cat = matchCategory(description)
  const timing = (item: Item) =>
    meal &&
    mealTime(p, n, meal, item, stops[index]?.duration ?? timeFor(item), when ?? stops[index]?.time)
  let related = false
  let matches = hotel ? exact : exact.filter(allowed)
  if (!matches.length && hotel) {
    matches = area
      ? matching(q, list, true)
      : list.filter((i) => q.length >= 3 && placeName(i).includes(q))
  } else if (!matches.length) {
    const dining = meal && !['breakfast', 'brunch'].includes(meal)
    const pool = list.filter(
      (i) =>
        (!area || within(i, area)) &&
        allowed(i) &&
        (!meal || i.kind === 'restaurant' || (!dining && treats.has(i.kind))),
    )
    const named = pool.filter((i) => placeName(i) === focus)
    if (named.length) matches = named
    else if (food || themes.length || !focus || (needs.length && !description)) {
      matches = matching(q, pool)
      // Keep distinctive features when there is also a cuisine constraint.
      if (food && !themes.length) {
        const details = clean(
          (' ' + description + ' ')
            .replace(' ' + cuisinePhrase(focus) + ' ', ' ')
            .replace(
              /\b(?:restaurants?|spots?|places?|food|cuisine|somewhere|eat|serving|serves|with|to)\b/g,
              ' ',
            ),
        )
        if (details) {
          const score = themeMatcher({ ...p.profile, theme: details, searches: undefined })
          matches = matches.filter((i) => score(i) || placeName(i).includes(details))
        }
      }
    } else if (cat) matches = pool.filter((i) => category(i) === cat)
    else if (description.length >= 3) {
      // Search the name and the indexed metadata together. A full phrase
      // match shouldn't hide relevant venues that use a different category.
      const score = themeMatcher({ ...p.profile, theme: description, searches: undefined })
      matches = pool.filter((i) => score(i) || placeName(i).includes(description))
    }
    if (!matches.length && searches?.length && !food && !themes.length) {
      const score = themeMatcher({ ...p.profile, theme: focus, searches })
      matches = pool.filter((i) => score(i) > 0)
      related = true
    }
    if (!meal && when !== undefined && matches.length) {
      const fitting = matches.filter(
        (i) =>
          fit(visitHours(i.id, dow, p.profile, false, n), when, stops[index]?.duration ?? timeFor(i)) ===
          when,
      )
      if (fitting.length) matches = fitting
      else return ask('Those visits don’t fit the listed hours at that time. Try another time or day.')
    }
    if (meal && matches.length) {
      matches = matches.filter((i) => timing(i) !== undefined)
      if (!matches.length)
        return ask(
          'I found places, but their listed hours or your scheduled stops don’t leave room for ' +
            meal +
            ' on day ' +
            n +
            '. Try a different time or day.',
        )
    }
  }
  const from = nearby && getItem(nearby).point
  const rank =
    !hotel && !cat && focus.length > 1
      ? themeMatcher({ ...p.profile, theme: focus, searches })
      : undefined
  const dinner = meal === 'dinner' || meal === 'supper'
  const costs = new Map(
    matches.map((i) => {
      const v = fact(i)
      const bonus = hotel
        ? 0
        : bookingFit(i, p.profile) +
          (dinner && v?.dinner ? 950 : 0) +
          (rank?.(i) ?? 0) * (near ? 100 : 240) +
          (v?.hours ? 150 : 0)
      return [i, (used.has(venueKey(i)) ? 100000 : 0) + (from ? distance(from, i.point) : 0) - bonus]
    }),
  )
  const score = (i: Item) => costs.get(i)!
  matches.sort((a, b) => score(a) - score(b))
  if (!matches.length && !hotel) {
    const where = area ? ' in ' + area : ''
    if (needs.length)
      return ask(
        'I couldn’t verify ' +
          needs.join(' and ') +
          where +
          ' for that request. Many venues don’t list those details. Try a wider area or check directly with a venue.',
      )
    if (area)
      return ask(
        'I couldn’t find a matching visit in ' +
          area +
          ' for day ' +
          n +
          '. Try a neighboring area or leave the area open.',
      )
    if (p.profile.diet && (meal || food))
      return ask(
        'I couldn’t confirm a listed option for your food preferences. Check with a restaurant or add one you know.',
      )
  }
  if (!matches.length)
    return ask(
      hotel
        ? 'I couldn’t match that hotel. Try a name like The Langham, or add your own under Stays.'
        : 'I couldn’t match that request to a mapped place. Try a broader description or add your own stop.',
    )
  // Preserve real branches at different addresses for an exact name.
  // Broad searches show one best option per venue instead of repeated chains.
  if (!hotel && !exact.length) {
    const unique = new Set<string>()
    matches = matches.filter((item) => {
      const key = venueKey(item)
      if (unique.has(key)) return false
      unique.add(key)
      return true
    })
  }
  if (matches.length === 1 && !related && !used.has(venueKey(matches[0]))) return matches[0]
  const selected = matches.find((i) => i.id === id)
  if (selected) return selected
  const reasons = interestsFor(p, n)
  return ask(
    hotel
      ? 'Which hotel should I use?'
      : related
        ? 'I found related places for day ' + n + '. Would one of these work?'
        : meal
          ? 'Where would you like ' + meal + ' on day ' + n + '?'
          : 'Which place would you like?',
    matches.slice(0, 8).map((i) => ({
      label: i.name,
      detail: [
        meal && timing(i) !== undefined ? clock(timing(i)!) : '',
        i.place ? summary(i) : category(i),
        street(i),
        needs.length ? needs.join(' · ') : venueInfo(i.id)?.tags.slice(0, 2).join(' · '),
        hotel ? '' : reasons(i).join(' · '),
        dinner ? (fact(i)?.dinner ? 'Dinner listed' : 'Check dinner service') : '',
        dinner && (withChildren(p.profile) || fact(i)?.minAge)
          ? fact(i)?.allAges
            ? 'All ages'
            : fact(i)?.minAge
              ? 'Ages ' + fact(i)!.minAge + '+'
              : 'Check age policy'
          : '',
        fact(i)?.indoorMonths ? 'Seasonal terrace' : '',
        near && from
          ? (distance(from, i.point) / 1000).toFixed(1) + ' km from ' + getItem(near).name
          : '',
        used.has(venueKey(i)) ? 'Already in trip' : '',
      ]
        .filter(Boolean)
        .join(' · '),
      pick: { id: i.id },
    })),
  )
}
type Route = ReturnType<typeof schedule>
function stopMatch(q: string) {
  const term = clean(q.replace(/\b(?:breakfast|lunch|dinner|supper|brunch)\b/g, ' '))
  const score = themeMatcher({ theme: term })
  return (a: Activity) =>
    q.length >= 3 &&
    (clean(nameOf(a)).includes(q) ||
      (!!a.id &&
        term.length >= 3 &&
        score(getItem(a.id)) >= 4 &&
        (!mealIn(q) || foodTypes.has(getItem(a.id).kind))))
}
export function target(
  route: Route,
  raw: string,
  n: number,
  picked?: number,
  second = false,
): number | Question {
  const all = route.stops.map(({ stop, time }, i) => ({ i, stop, time, name: clean(nameOf(stop)) }))
  if (!all.length) return ask('Day ' + n + ' has no stops yet. Try “Add a café on day ' + n + '”.')
  const number = stopNumber(raw, all.length)
  if (number !== undefined && all[number - 1]) return number - 1
  const q = landmarkNames(clean(raw))
  const cat = matchCategory(q)
  const exact = all.filter((s) => s.name === q)
  const matchesStop = stopMatch(q)
  const matches =
    number !== undefined
      ? []
      : exact.length
        ? exact
        : all.filter(({ stop }) =>
            cat
              ? stop.id &&
                (category(getItem(stop.id)) === cat ||
                  (cat === 'Restaurant' &&
                    foodTypes.has(getItem(stop.id).kind) &&
                    !treats.has(getItem(stop.id).kind)))
              : matchesStop(stop),
          )
  if (matches.length === 1) return matches[0].i
  const options = matches.length ? matches : all
  if (picked !== undefined && options.some((o) => o.i === picked)) return picked
  return ask(
    second
      ? 'Which other stop on day ' + n + '?'
      : matches.length
        ? 'Which one on day ' + n + '?'
        : 'Which stop on day ' + n + ' do you mean?',
    options.map(({ i, stop, time }) => ({
      label: i + 1 + '. ' + nameOf(stop),
      detail: clock(time),
      pick: second ? { second: i } : { index: i },
    })),
  )
}
const label = (n: number) => 'Day ' + n
const describe = (route: Route, i: number) =>
  nameOf(route.stops[i].stop) + ' · ' + clock(route.stops[i].time)
const hasIssue = (s: Route) => s.conflict || s.stops.some((a) => a.warnings.length > 0)
export function review(
  old: Plan,
  plan: Plan,
  days: number[],
  title: string,
  before: string,
  after: string,
  notes: string[] = [],
  nights?: string,
): Decision {
  if (!validPlan(plan)) return ask('I couldn’t verify this change. Try another time, place or amount.')
  const focus = days.at(-1)!
  const warnings: string[] = []
  let reference: Reference | undefined
  for (const n of nights ? [] : days) {
    const base = schedule(old, n),
      next = schedule(plan, n)
    if (n === focus) {
      const originals = new Set(base.stops.map((s) => s.stop))
      const changed = next.stops.flatMap(({ stop }, i) => (originals.has(stop) ? [] : [i]))
      if (changed.length === 1) reference = { day: n, index: changed[0] }
    }
    if (next.late && !next.stops.some((a) => a.warnings.includes('Past your finish window')))
      warnings.push(label(n) + ' · Return is past your finish window.')
    if (hasIssue(next)) {
      for (const a of next.stops)
        if (a.warnings.length)
          warnings.push(label(n) + ' · ' + nameOf(a.stop) + ' · ' + a.warnings.join(', ') + '.')
      if (next.conflict) warnings.push(label(n) + ' · Return after midnight.')
    }
    if (next.missing) notes.push(label(n) + ' has a connection I can’t estimate.')
    else if (!base.missing && base.minutes !== next.minutes)
      notes.push(
        label(n) +
          (next.mixed || base.mixed ? ' travel · ' : ' walking · ') +
          base.minutes +
          ' → ' +
          next.minutes +
          ' min',
      )
    if (next.longWalk && !base.longWalk) notes.push('One walk now takes more than 10 minutes.')
    const shifted = next.stops.filter((a) =>
      base.stops.some((b) => a.stop === b.stop && a.time !== b.time),
    )
    if (shifted.length)
      notes.push(
        'Flexible times also shift for ' +
          shifted.map((a) => nameOf(a.stop) + ' (' + clock(a.time) + ')').join(', ') +
          '.',
      )
  }
  const prev = costOf(old),
    bill = costOf(plan)
  if (prev.total !== bill.total) {
    notes.push(
      'Known costs · ' +
        cash(prev.total, old) +
        ' → ' +
        cash(bill.total, plan) +
        (bill.missing ? ' (partial)' : ''),
    )
    if ((bill.remaining ?? 0) < 0)
      warnings.push('That’s ' + cash(-bill.remaining!, plan) + ' over your budget.')
  }
  return {
    kind: 'preview',
    plan,
    focus,
    affected: days,
    reference,
    title,
    before,
    after,
    notes,
    warnings,
    hotel: !!nights,
    scope: nights ?? (days.length === 1 ? label(focus) + ' only' : days.map(label).join(' → ')),
  }
}
function hotelEdit(p: Plan, n: number, intent: Intent, id?: string): Decision {
  const last = intent.to ? parseDay(intent.to, p.profile, n) : n
  const until = last === undefined ? 0 : last + (/^(?:on |to )?day\b/i.test(intent.to) ? 0 : 1)
  if (!intent.day || n >= until || until > p.profile.days!)
    return ask(
      'Which nights? Use the nights you’ll sleep there, like “Stay at The Langham for nights 1–2”.',
    )
  const place = findPlace(p, n, intent.value, true, -1, id)
  if ('options' in place) return place
  const overlaps = p.stays.filter((s) => s.from < until && s.until > n)
  if (overlaps.some((s) => s.id === place.id && s.from <= n && s.until >= until))
    return ask('You’re already staying there on those nights.')
  // Preserve even a partial rate on any of the requested nights already at that hotel.
  let stays = p.stays
  let start = n
  for (const block of overlaps.filter((s) => s.id === place.id)) {
    if (block.from > start)
      stays = putStay(stays, { id: place.id, from: start, until: block.from }, p.profile.days!)
    start = block.until
  }
  if (start < until) stays = putStay(stays, { id: place.id, from: start, until }, p.profile.days!)
  const before = [...new Set(overlaps.map(nameOf))]
  if (overlaps.reduce((a, s) => a + Math.min(s.until, until) - Math.max(s.from, n), 0) < until - n)
    before.push('No stay set')
  return review(
    p,
    { ...p, stays, staysEdited: true },
    [n],
    'Change your stay',
    before.join(' · '),
    place.name,
    [
      'I’ll keep your stops and update the hotel walks. The new nights have no rate yet. No reservation is made.',
    ],
    until === n + 1 ? 'Night ' + n + ' only' : 'Nights ' + n + '–' + (until - 1),
  )
}

function reorder(p: Plan, n: number, route: Route): Decision {
  const stops = route.stops.map((s) => s.stop)
  const flexible = stops.flatMap((s, i) => (s.id && s.time === undefined ? [i] : []))
  if (route.missing || stops.length > 20)
    return ask('I can compare up to 20 stops with mapped walks. Try swapping two stops by number.')
  let best = route,
    choice: Plan | undefined
  for (const i of flexible)
    for (const j of flexible) {
      if (j <= i) continue
      const order = [...stops]
      order[i] = stops[j]
      order[j] = stops[i]
      const next = setDay(p, n, order),
        trial = schedule(next, n)
      if (
        !trial.missing &&
        !hasIssue(trial) &&
        (route.mixed ? trial.walkingMinutes < best.walkingMinutes : trial.meters < best.meters) &&
        trial.minutes <= best.minutes
      ) {
        best = trial
        choice = next
      }
    }
  if (!choice)
    return ask(
      'I couldn’t find a shorter walk by swapping two flexible stops on day ' +
        n +
        '. I kept your route.',
    )
  const line = (r: Route) => r.meters + ' m · ' + r.stops.map((s) => nameOf(s.stop)).join(' → ')
  return review(p, choice, [n], 'Shorten the walk', line(route), line(best))
}

// Keep all other stops in order. Prefer the closest position that respects
// fixed times and the walking time between visits.
function insertionPoint(p: Plan, n: number, activity: Activity) {
  const { time } = activity
  const list = p.days[n]?.stops ?? []
  if (time === undefined) return list.length
  const route = schedule(p, n)
  const pos = route.stops.findIndex((s) => s.time >= time)
  const start = pos < 0 ? list.length : pos
  for (let i = start; i >= Math.max(0, start - 10); i--) {
    const test = [...list]
    test.splice(i, 0, activity)
    const trial = schedule(setDay(p, n, test), n)
    if (!hasIssue(trial)) return i
    if (i > 0 && list[i - 1].time !== undefined) break
  }
  return start
}

export function resolveEdit(
  p: Plan,
  current: number,
  intent: Intent,
  pick: Choices = {},
  searches?: string[],
): Decision {
  const { action, day, to, value, time } = intent
  if (action === 'optimize') return ask('Choose Optimize whole trip in Review trip to compare days.')
  if (action === 'defer') return ask('Include a delay or disruption and a later day for missed visits.')
  if (action === 'indoors')
    return ask('Try an indoor alternative for a flexible outdoor stop in Travel mode.')
  if (action === 'reroute')
    return ask('Choose Find a detour on a transit leg to compare alternate routes.')
  if (action === 'replan')
    return ask('Open Travel mode and select where to resume before adjusting the day.')
  let n = parseDay(day, p.profile, current)
  // For a named place on a different day, ask before changing scope.
  const query = clean(intent.target)
  const matchesStop = stopMatch(query)
  const lockElsewhere = action === 'lock' && !!day && !!n && n > 0 && n <= p.profile.days!
  if (
    (!day || lockElsewhere) &&
    query.length >= 3 &&
    !matchCategory(query) &&
    stopNumber(query, 1) === undefined &&
    !p.days[n ?? current]?.stops.some(matchesStop)
  ) {
    const matches = Object.entries(p.days).flatMap(([key, d]) =>
      d.stops.flatMap((a, index) =>
        matchesStop(a)
          ? [
              {
                label: label(+key) + ' · ' + nameOf(a),
                detail: 'Stop ' + (index + 1),
                pick: { sourceDay: +key, index },
              },
            ]
          : [],
      ),
    )
    if (matches.length) {
      if (!matches.some((m) => m.pick.sourceDay === pick.sourceDay && m.pick.index === pick.index))
        return ask(
          lockElsewhere
            ? 'I found this on another day. Move it to day ' + n + ' and lock it there?'
            : 'I found this on a different day. Is this what you meant?',
          matches,
        )
      if (lockElsewhere && n && pick.sourceDay && pick.index !== undefined) {
        const moved = resolveEdit(p, pick.sourceDay, {
          action: 'move',
          target: 'stop ' + (pick.index + 1),
          day: '',
          to: 'day ' + n,
          time: '',
          value: '',
        })
        if (moved.kind !== 'preview' || !moved.reference) return moved
        const idx = moved.reference.index
        const held = resolveEdit(moved.plan, n, {
          action: 'lock',
          target: 'stop ' + (idx + 1),
          day: '',
          to: '',
          time: '',
          value: '',
        })
        if (held.kind !== 'preview') return held
        return review(p, held.plan, [pick.sourceDay, n], 'Move and lock', moved.before, held.after)
      }
      n = pick.sourceDay
    }
  }

  const count = p.profile.days!
  const invalid = () => ask('Which day do you mean? Use a day number from 1 to ' + count + '.')
  if (!n || n < 1 || n > count) return invalid()
  if (action === 'clarify') return ask('Which stop or day do you mean? Try including the stop number.')
  if (action === 'stay') return hotelEdit(p, n, intent, pick.id)
  if (to && action !== 'move') return invalid()
  const offset = action === 'move' ? offsetMinutes(time) : undefined
  let when = time ? parseTime(time) : undefined
  if (time && when === undefined && offset === undefined)
    return ask('What time works? Try “4 pm” or “16:00”.')
  const route = schedule(p, n),
    list = route.stops.map((s) => s.stop)
  if (action === 'shorten_walk') return reorder(p, n, route)
  const relaxed = action === 'relax'
  const index =
    action === 'add'
      ? list.length
      : relaxed
        ? list.reduce(
            (best, a, i) =>
              a.id &&
              !a.locked &&
              a.time === undefined &&
              a.price === undefined &&
              !clean(landmarkNames(p.profile.must ?? '')).includes(clean(nameOf(a)))
                ? i
                : best,
            -1,
          )
        : target(route, intent.target, n, pick.index)
  if (typeof index !== 'number') return index
  if (index < 0) return ask('There’s no flexible stop to drop. Tell me which stop you’d like to remove.')
  const stop = list[index]
  if (offset !== undefined) {
    when = route.stops[index].time + offset
    if (when < 0 || when >= 1440)
      return ask('That would cross midnight. Which day and time do you want?')
  }
  const before = stop ? describe(route, index) : 'No stop here yet'
  const note = stop?.price !== undefined ? ['The old stop’s price will be removed.'] : []
  if (action === 'lock' || action === 'unlock') {
    const lock = action === 'lock'
    if (lock === !!stop.locked)
      return unchanged(nameOf(stop) + (lock ? ' is already locked.' : ' is already editable.'))
    const at = route.stops[index].time
    if (lock && at >= 1440) return ask('Move this visit before midnight to lock it.')
    list[index] = lock ? { ...stop, time: at, locked: true } : { ...stop, locked: undefined }
    return review(
      p,
      setDay(p, n, list),
      [n],
      lock ? 'Lock stop' : 'Unlock stop',
      before,
      nameOf(stop) + (lock ? ' · Locked at ' : ' · Editable at ') + clock(at),
    )
  }
  if (stop?.locked && action !== 'price')
    return ask(nameOf(stop) + ' is locked. Unlock it before changing this stop.')
  if (action === 'remove' || relaxed) {
    list.splice(index, 1)
    return review(
      p,
      setDay(p, n, list),
      [n],
      relaxed ? 'Make room to explore' : 'Remove stop',
      before,
      stop.duration + ' min of free time',
      note,
    )
  }
  if (action === 'swap') {
    const j = target(route, value, n, pick.second, true)
    if (typeof j !== 'number') return j
    if (j === index) return ask('Choose two different stops to swap.')
    const other = list[j]
    if (other.locked) return ask(nameOf(other) + ' is locked. Unlock it before swapping stops.')
    list[index] = { ...other, time: stop.time }
    list[j] = { ...stop, time: other.time }
    const line = (r: Route) =>
      [Math.min(index, j), Math.max(index, j)].map((i) => describe(r, i)).join(' → ')
    const next = setDay(p, n, list)
    return review(p, next, [n], 'Swap stops', line(route), line(schedule(next, n)), [
      'Fixed times stay in their slots.',
    ])
  }
  if (action === 'duration') {
    const minutes = parseDuration(value)
    if (!minutes) return ask('How long would you like to stay? Try “Make stop 2 45 minutes”.')
    if (minutes === stop.duration) return unchanged('You already have that much time there.')
    list[index] = { ...stop, duration: minutes }
    return review(
      p,
      setDay(p, n, list),
      [n],
      'Change visit length',
      nameOf(stop) + ' · ' + stop.duration + ' min',
      nameOf(stop) + ' · ' + minutes + ' min',
    )
  }
  if (action === 'price') {
    const match = value
      .trim()
      .match(/^([$£€¥₹]?)(\d+(?:\.\d{1,2})?)(?:\s+(each|per person|total|for everyone))?$/i)
    const currency = p.profile.currency ?? 'USD'
    const symbols: Record<string, string> = {
      USD: '$',
      AUD: '$',
      CAD: '$',
      GBP: '£',
      EUR: '€',
      INR: '₹',
      JPY: '¥',
      MXN: '$',
    }
    if (!match || (match[1] && match[1] !== symbols[currency]))
      return ask('Give me the cost in ' + currency + ' and say “per person” or “total”.')
    const price = +match[2],
      perPerson = /each|per person/i.test(match[3] ?? '')
    if (p.profile.travelers! > 1 && !match[3])
      return ask('Is that per person or for everyone? Include “per person” or “total” in your request.')
    const priceOf = (a: Activity) =>
      nameOf(a) +
      ' · ' +
      (a.price === undefined ? 'Unknown' : cash(a.price, p) + (a.perPerson ? ' each' : ' total'))
    list[index] = { ...stop, price, perPerson }
    return review(
      p,
      setDay(p, n, list),
      [n],
      'Update your estimate',
      priceOf(stop),
      priceOf(list[index]),
    )
  }
  if (action === 'replace' || action === 'add') {
    const item = findPlace(p, n, value, false, index, pick.id, when, searches, pick.near)
    if ('options' in item) return item
    const why = interestsFor(p, n)(item)
    if (why.length) note.push('Matches ' + why.join(', ') + '.')
    const meal = mealIn(value)
    const duration = stop?.duration ?? timeFor(item)
    const fixed = when ?? stop?.time
    const suggested = meal && fixed === undefined ? mealTime(p, n, meal, item, duration) : undefined
    if (meal) {
      if (suggested !== undefined)
        note.push('I suggested ' + clock(suggested) + ' for ' + meal + '. You can change the time.')
      const v = fact(item)
      note.push(
        v?.dinner && (meal === 'dinner' || meal === 'supper')
          ? 'Dinner listed · ' + v.detail + '. Confirm meal service for your date.'
          : 'Check meal service, hours and any age restrictions with the venue.',
      )
    }
    const activity = { id: item.id, duration, time: fixed ?? suggested }
    let i = index
    if (stop && suggested === undefined && when === undefined) list[i] = activity
    else {
      if (stop) list.splice(index, 1)
      const near =
        pick.near && !stop && activity.time === undefined
          ? list.findIndex((s) => s.id === pick.near)
          : -1
      if (near >= 0) {
        const score = (at: number) => {
          const trial = schedule(setDay(p, n, [...list.slice(0, at), activity, ...list.slice(at)]), n)
          return conflictCount(trial) * 10000 + trial.missing * 1000 + trial.minutes
        }
        i = score(near) <= score(near + 1) ? near : near + 1
      } else i = insertionPoint(stop ? setDay(p, n, list) : p, n, activity)
      list.splice(i, 0, activity)
    }
    const next = setDay(p, n, list)
    return review(
      p,
      next,
      [n],
      stop ? 'Replace stop' : 'Add a stop',
      stop ? before : list.length - 1 + ' stops planned',
      describe(schedule(next, n), i),
      note,
    )
  }
  const dest = parseDay(to, p.profile, n)
  if (!dest || dest < 1 || dest > count) return invalid()
  if (n === dest && when === undefined)
    return ask('That stop is already on day ' + n + '. What time would you like?')
  list.splice(index, 1)
  const source = setDay(p, n, list)
  const rest = schedule(source, dest).stops
  const meal = mealIn(intent.target)
  if (when === undefined && meal && stop.time === undefined && stop.id)
    when = mealTime(source, dest, meal, getItem(stop.id), stop.duration)
  const moved = when !== undefined ? { ...stop, time: when } : stop
  const i = insertionPoint(source, dest, moved)
  const targetList = rest.map((s) => s.stop)
  targetList.splice(i, 0, moved)
  const next = setDay(source, dest, targetList)
  const after = describe(schedule(next, dest), i)
  if (dest === n && before === after && index === i && stop.time === when)
    return unchanged('It’s already set for that time.')
  return review(
    p,
    next,
    n === dest ? [n] : [n, dest],
    n === dest ? 'Change stop time' : 'Move stop',
    before,
    after,
  )
}
