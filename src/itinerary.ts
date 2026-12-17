import {
  family,
  note,
  foodTypes,
  treats,
  arts,
  music,
  outdoor,
  preferences,
  themed,
  serves,
  within,
  display,
  typeOf,
  summary,
} from './guide.ts'
import { ranks } from './routePreferences.ts'
import { isPriority } from '../shared/profile.ts'
import { retiredSites } from './visitor.ts'
import { venueKey, requestedTags, hasAll, profileRequirements } from './venueInfo.ts'
import { travelWindow } from './travel.ts'
import { cutoff, validTiming, type Timing } from '../shared/timing.ts'
import { calendarWarning } from './visitDates.ts'
import { hoursLabel, fit, visitHours, weekday as localWeekday } from './hours.ts'
import { orderStops, slotFor, dayTiming, mealTarget } from './optimize.ts'
import { validAllowances, type Allowances } from './budget.ts'
import {
  eligible,
  bookingFit,
  suitableAge,
  seasonalMismatch,
  themeMatcher,
  requiredFeatures,
  fact,
  describePlace,
} from './theme.ts'
import { centers } from '../shared/areas.ts'
import { regionalPair, extraPlaces, citywide } from './cityData.ts'
import type { Mode, Walk } from './walkEngine.ts'
import { after } from '../shared/stay.ts'
import { validTrip, type Trip } from '../shared/profile.ts'
import { getItem, distance, hotels, landmarkNames, type Item } from './discovery.ts'
import { fitsDay, windowLabel } from './conversation.ts'
import { nextTopic } from './preferences.ts'
import { coreIds, routedIds, walkingLeg, trainUnavailable } from './pedestrian.ts'
import { validAvoid, type Avoid } from '../shared/alerts.ts'

export type PlaceRef = { id?: string; custom?: string }
export type Activity = PlaceRef & {
  waitAfter?: number
  locked?: boolean
  duration: number
  time?: number
  price?: number
  perPerson?: boolean
}
export type StayBlock = PlaceRef & { from: number; until: number; rate?: number }
export type Day = {
  timing?: Timing
  stops: Activity[]
  edited?: boolean
  modes?: Record<string, Mode>
  detours?: Record<string, Avoid>
}
export type Connection = {
  avoid?: Avoid
  from: string
  to: string
  key: string
  mode: Mode
  date: string
  departure: number
  trainFallback?: boolean
  leg?: Walk
}
export const labels: Record<Mode, string> = {
  ...ranks,
  walk: 'Walk',
  drive: 'Drive',
  train: 'Train + walk',
  bus: 'Bus + walk',
  access: 'Accessible stations',
  bike: 'Bike',
}
export type Plan = {
  memory?: { day: number; index: number }
  allowances?: Allowances
  profile: Trip
  staysEdited?: boolean
  title: string
  days: Record<number, Day>
  stays: StayBlock[]
  flights?: number
}
export const palette = ['#1658ed', '#087d71', '#8b46c4', '#c84b28', '#196a92']
export const colorFor = (day: number) => palette[(day - 1) % palette.length]
export const nameOf = (place: PlaceRef) => (place.id ? getItem(place.id).name : place.custom!)
export const stayOn = (plan: Plan, night: number) =>
  plan.stays.find((s) => s.from <= night && night < s.until)
export const rateOK = (n: unknown) =>
  n === undefined || (typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1e9)
const dayOK = (day: number, count: number) => Number.isSafeInteger(day) && day >= 1 && day <= count
const textOK = (x: unknown) => typeof x === 'string' && !!x.trim() && x.length <= 120 && !/[<>]/.test(x)
function refOK(r: PlaceRef, hotel = false, pins?: Map<string, string>) {
  if (typeof r?.id === 'string') {
    const kind = getItem(r.id)?.kind ?? pins?.get(r.id)
    return kind !== undefined && (!hotel || kind === 'hotel') && r.custom === undefined
  }
  return r?.id === undefined && textOK(r?.custom)
}
export function validPlan(value: unknown, pins?: Map<string, string>): value is Plan {
  if (!value || typeof value !== 'object') return false
  const p = value as Plan
  if (
    (p.staysEdited !== undefined && typeof p.staysEdited !== 'boolean') ||
    !validTrip(p.profile) ||
    (p.allowances !== undefined && !validAllowances(p.allowances)) ||
    nextTopic(p.profile) !== 'review' ||
    !textOK(p.title) ||
    !rateOK(p.flights) ||
    !Array.isArray(p.stays) ||
    !p.days ||
    Array.isArray(p.days) ||
    typeof p.days !== 'object'
  )
    return false
  const count = p.profile.days!
  const m = p.memory
  if (
    m !== undefined &&
    (!m ||
      typeof m !== 'object' ||
      Object.keys(m).length !== 2 ||
      !dayOK(m.day, count) ||
      !Number.isSafeInteger(m.index) ||
      m.index < 0 ||
      !p.days[m.day]?.stops?.[m.index])
  )
    return false
  let end = 1
  for (const s of p.stays) {
    if (
      !refOK(s, true, pins) ||
      !dayOK(s.from, count) ||
      !dayOK(s.until, count) ||
      s.from < end ||
      s.from >= s.until ||
      !rateOK(s.rate)
    )
      return false
    end = s.until
  }
  return Object.entries(p.days).every(
    ([key, d]) =>
      String(+key) === key &&
      dayOK(+key, count) &&
      Array.isArray(d?.stops) &&
      (d.timing === undefined || validTiming(d.timing)) &&
      (d.edited === undefined || typeof d.edited === 'boolean') &&
      (d.detours === undefined ||
        (!!d.detours &&
          typeof d.detours === 'object' &&
          !Array.isArray(d.detours) &&
          Object.entries(d.detours).every(
            ([key, v]) =>
              key.length <= 160 &&
              /^[a-zA-Z0-9_/-]+\|[a-zA-Z0-9_/-]+\|\d+$/.test(key) &&
              isPriority(d.modes?.[key]) &&
              validAvoid(v),
          ))) &&
      (d.modes === undefined ||
        (!!d.modes &&
          typeof d.modes === 'object' &&
          !Array.isArray(d.modes) &&
          Object.entries(d.modes).every(
            ([key, m]) => key.length <= 160 && typeof m === 'string' && Object.hasOwn(labels, m),
          ))) &&
      d.stops.every(
        (a) =>
          refOK(a, false, pins) &&
          (a.locked === undefined || (a.locked === true && a.time !== undefined)) &&
          dayOK(a.duration, 1440) &&
          (a.waitAfter === undefined || dayOK(a.waitAfter, 1439)) &&
          rateOK(a.price) &&
          (a.perPerson === undefined || typeof a.perPerson === 'boolean') &&
          (a.time === undefined || (Number.isInteger(a.time) && a.time >= 0 && a.time < 1440)),
      ),
  )
}

// Nights are half-open intervals. Assigning nights replaces only the overlapping portion.
export function putStay(stays: StayBlock[], entry: StayBlock, count: number, editing?: StayBlock) {
  if (
    !dayOK(entry.from, count) ||
    !dayOK(entry.until, count) ||
    entry.until <= entry.from ||
    !refOK(entry, true) ||
    !rateOK(entry.rate)
  )
    throw Error('Invalid hotel or dates')
  const next: StayBlock[] = []
  for (const s of stays) {
    if (s === editing) continue
    if (s.until <= entry.from || s.from >= entry.until) next.push(s)
    else {
      if (s.from < entry.from) next.push({ ...s, until: entry.from })
      if (s.until > entry.until) next.push({ ...s, from: entry.until })
    }
  }
  next.push(entry)
  return next
    .sort((a, b) => a.from - b.from)
    .reduce<StayBlock[]>((all, s) => {
      const last = all.at(-1)
      if (
        last &&
        last.until === s.from &&
        last.id === s.id &&
        last.custom === s.custom &&
        last.rate === s.rate
      )
        all[all.length - 1] = { ...last, until: s.until }
      else all.push(s)
      return all
    }, [])
}
export function gaps(stays: StayBlock[], count: number) {
  const open: { from: number; until: number }[] = []
  let start = 1
  for (const s of stays) {
    if (start < s.from) open.push({ from: start, until: s.from })
    start = s.until
  }
  if (start < count) open.push({ from: start, until: count })
  return open
}
export function setDay(plan: Plan, n: number, stops: Activity[]): Plan {
  const m = plan.memory
  const index = m?.day === n ? stops.indexOf(plan.days[n].stops[m.index]) : -1
  const next = { ...plan, days: { ...plan.days, [n]: { ...plan.days[n], stops, edited: true } } }
  if (m?.day === n) {
    if (index < 0) delete next.memory
    else next.memory = { day: n, index }
  }
  return next
}
export function moveStop(p: Plan, from: number, i: number, to: number, index: number) {
  if (!dayOK(to, p.profile.days!)) return p
  const source = [...p.days[from].stops]
  const [activity] = source.splice(i, 1)
  if (!activity || activity.locked) return p
  const next = setDay(p, from, source)
  const dest = [...(next.days[to]?.stops ?? [])]
  dest.splice(index, 0, activity)
  return setDay(next, to, dest)
}
const normalized = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
const venues = routedIds
  .map(getItem)
  .filter((x) => x.kind !== 'hotel' && x.kind !== 'bicycle_rental' && (x.place || coreIds.has(x.id)))
function candidates(p: Trip) {
  const all = !!(p.theme || p.wishes)
  const intent = preferences([...(p.interests ?? []), p.must].join(' '))
  if (!all && !intent.themes.length && !intent.area) return venues
  const extra: Item[] = []
  for (const id of extraPlaces.keys()) {
    const i = getItem(id)
    if (!note(i)) continue
    if (
      all ||
      intent.themes.some((t) => themed(i, t)) ||
      (intent.area &&
        within(i, intent.area) &&
        ['park', 'mural', 'library', 'historic_exterior', 'fieldhouse'].includes(i.kind))
    )
      extra.push(i)
  }
  return [...venues, ...extra]
}
export function wishMatchers(profile: Trip) {
  return (profile.wishes ?? []).map((w) => {
    const score = themeMatcher({ ...profile, theme: w.theme, searches: w.searches })
    const { themes, food, area } = preferences(w.theme)
    const needs = requestedTags(w.theme)
    const requiredPlace = requiredFeatures(w.theme)
    return (i: Item) =>
      (area && !within(i, area)) ||
      (needs.length && !hasAll(i, needs)) ||
      (food && !serves(i, food)) ||
      (requiredPlace && !requiredPlace(i))
        ? 0
        : score(i) ||
          (!profile.avoid &&
          eligible(i, profile) &&
          (themes.some((t) => themed(i, t)) || (food && serves(i, food)))
            ? 2
            : 0)
  })
}
export function groupPreview(profile: Trip) {
  const requests = profile.wishes!.map((w) =>
    [
      w.theme,
      w.who
        ? 'for ' + (/^(?:me|i)$/i.test(w.who) ? 'you' : 'your ' + w.who.replace(/^(?:my|our) /i, ''))
        : '',
      windowLabel(w.when),
    ]
      .filter(Boolean)
      .join(' '),
  )
  const joined = new Intl.ListFormat('en').format(requests)
  return (
    (profile.travelers ? 'I’m planning for ' + profile.travelers + '. ' : '') +
    'I’ll look for ' +
    joined +
    '.'
  )
}
export function themePreview(profile: Trip) {
  const score = themeMatcher(profile)
  const area = preferences(profile.interests?.join(' ') ?? '').area
  const matches = candidates(profile)
    .map((item) => ({ item, score: score(item) }))
    .filter((x) => x.score > 0 && (!area || within(x.item, area)))
    .sort((a, b) => b.score - a.score)
  if (!matches.length) return ''
  return matches
    .slice(0, 2)
    .map(({ item }) => describePlace(item))
    .join(' and ')
}
const categories: Record<string, string[]> = {
  Shopping: ['Nordstrom', 'The Shops at North Bridge', 'Apple Store'],
  'Live music': ['House of Blues', 'Blue Chicago'],
  Outdoors: [
    'Lincoln Park Zoo',
    'Northerly Island',
    'Museum Campus',
    'Navy Pier',
    'North Avenue Beach',
    'Ohio Street Beach',
  ],
  'Art & museums': [
    'Arts Club of Chicago',
    'Shedd Aquarium',
    'Adler Planetarium',
    'Tree Studios',
    'Illinois Holocaust Museum Presents Experience360',
  ],
  History: [
    'Former Chicago Historical Society Building',
    'Former Medinah Temple',
    'Page Brothers Building',
    'Reid-Murdoch Center',
    '35 East Wacker',
  ],
  Architecture: [
    'Wrigley Building',
    'Tribune Tower',
    'London Guarantee Building',
    'Chicago Theatre',
    'Marina City 1',
    'Aqua',
    '333 North Michigan',
    'NBC Tower',
  ],
}
export function category(item: Item) {
  if (item.kind === 'stationery_shop') return 'Shopping'
  if (item.kind === 'cafe') return 'Café'
  if (item.kind === 'restaurant') return 'Restaurant'
  if (item.kind === 'hotel') return 'Hotel'
  const kind = typeOf(item)
  if (outdoor.has(kind)) return 'Outdoors'
  if (music.has(kind)) return 'Live music'
  if (family.has(kind)) return 'Family fun'
  if (arts.has(kind)) return 'Art & museums'
  if (kind === 'historic' || kind === 'memorial') return 'History'
  if (kind === 'mural') return 'Art & museums'
  if (kind === 'historic_exterior') return 'Architecture'
  if (
    item.kind === 'gallery' ||
    item.kind === 'museum' ||
    item.name === 'Cloud Gate' ||
    item.name === 'Crown Fountain'
  )
    return 'Art & museums'
  if (item.name === 'Jay Pritzker Pavilion') return 'Live music'
  return (
    Object.keys(categories).find((c) => categories[c].includes(item.name)) ??
    (item.kind === 'theatre'
      ? 'Theatre'
      : item.kind === 'arts_centre'
        ? 'Art & museums'
        : item.place && !coreIds.has(item.id)
          ? display(kind)
          : 'Architecture')
  )
}
export const labelOf = (a: PlaceRef) => (a.id ? category(getItem(a.id)) : 'Your activity')
export const timeFor = (item?: Item) =>
  item && ['mural', 'historic_exterior', 'memorial', 'public_bookcase'].includes(item.kind)
    ? 20
    : item && fact(item)
      ? fact(item)!.duration
      : item?.kind === 'restaurant'
        ? 75
        : item && treats.has(item.kind)
          ? 30
          : item && ['zoo', 'museum', 'aquarium'].includes(typeOf(item))
            ? 120
            : item && music.has(typeOf(item))
              ? 90
              : 45
const isMeal = (x: Item) => foodTypes.has(x.kind)
function initialStays(p: Trip): StayBlock[] {
  if (p.days === 1 || !p.hotel || p.hotel === 'Already arranged') return []
  const q = normalized(p.hotel)
  const exact =
    hotels.find((h) => normalized(h.name) === q) ??
    hotels.find((h) => q.length > 4 && normalized(h.name).includes(q))
  const zone = preferences(p.hotel).area
  if (
    !exact &&
    zone &&
    [
      normalized(zone),
      'hotel in ' + normalized(zone),
      'hotel near ' + normalized(zone),
      'a hotel in ' + normalized(zone),
      'stay in ' + normalized(zone),
    ].includes(q)
  ) {
    const nearby = hotels
      .filter((x) => within(x, zone))
      .sort((a, b) => distance(a.point, centers[zone]) - distance(b.point, centers[zone]))[0]
    if (nearby) return [{ from: 1, until: p.days!, id: nearby.id }]
  }
  const requested = Number(q.match(/\b(\d+) hotels\b/)?.[1] ?? 0)
  if ((p.hotel === 'Split my stay' || requested > 1) && p.days! > 2) {
    const bases = ['Loop', 'River North', 'Magnificent Mile'].map((name) =>
      hotels.find((h) => h.name.includes(name))!,
    )
    const list = [...new Set([...bases, ...hotels])]
    const nights = p.days! - 1
    const parts = Math.min(requested || 2, nights, list.length)
    return list.slice(0, parts).map((item, i) => ({
      from: 1 + Math.ceil((i * nights) / parts),
      until: 1 + Math.ceil(((i + 1) * nights) / parts),
      id: item.id,
    }))
  }
  // Keep specific unmapped stays as the traveler's own entry, with no invented coordinates.
  if (
    !exact &&
    !/^(?:flexible|downtown|boutique|budget friendly|split my stay|(?:downtown|luxury|boutique|budget|quiet|affordable|central|riverfront|cheap|upscale) (?:hotel|room|accommodation))$/.test(
      q,
    ) &&
    !requested &&
    p.hotel.length <= 120
  )
    return [{ from: 1, until: p.days!, custom: p.hotel }]
  return [{ from: 1, until: p.days!, id: (exact ?? hotels[0]).id }]
}

// A changed activity brief can use an empty day. Budget or lodging edits
// alone must leave a deliberately cleared day alone.
export function newActivities(profile: Trip, before: Trip) {
  const fields = ['interests', 'wishes', 'theme', 'searches', 'must', 'avoid', 'diet', 'access'] as const
  return fields.some((field) => JSON.stringify(before[field]) !== JSON.stringify(profile[field]))
}
function buildDays(profile: Trip, stays: StayBlock[], previous?: Plan, only?: number) {
  const count = profile.days!
  const days: Record<number, Day> = {}
  const used = new Set<string>()
  const notes = profile.notes ?? ''
  const exclusions = /\b(?:avoid|skip|no|don't want|not into)\s+[^,.;!?]+/gi
  const wanted = landmarkNames(
    normalized([profile.must, notes.replace(exclusions, '')].filter(Boolean).join(' ')),
  )
  const avoided = landmarkNames(
    normalized([profile.avoid, ...(notes.match(exclusions) ?? [])].filter(Boolean).join(' ')),
  )
  const interests = profile.interests ?? []
  const focused = interests.includes('Architecture') || interests.includes('History')
  const search = themeMatcher(profile)
  const wishes = wishMatchers(profile)
  const remaining = new Set(wishes.map((_, i) => i))
  const criteria = preferences([...interests, wanted].join(' '))
  const excluded = preferences(avoided)
  // An area named for one traveler is local to that request. It must not
  // exclude another person's choices elsewhere in the city.
  const scopedAreas = new Set(profile.wishes?.map((w) => preferences(w.theme).area).filter(Boolean))
  const area = criteria.area && !scopedAreas.has(criteria.area) ? criteria.area : undefined
  const food = criteria.food
  const specificMusic = criteria.themes.some((t) => t === 'jazz' || t === 'blues')
  const themes = criteria.themes.filter((t) => !(specificMusic && t === 'live music'))
  const mealTags = themes.filter((t) => t === 'outdoor seating' || t === 'indoor seating')
  const breakfast = ['bakeries', 'bakery', 'coffee', 'ice cream']
  const foodie = interests.includes('Food') || !!food || themes.some((t) => breakfast.includes(t))
  // Leave room for the requested activities and a meal before adding a café.
  const outings = new Set(
    themes.filter((t) => !breakfast.includes(t)).map((t) => (t === 'museums' ? 'museum' : t)),
  )
  const kids = interests.includes('Family fun')
  const short = profile.walking === 'Short walks'
  const pace = profile.pace

  const typical = pace === 'Relaxed' ? 3 : pace === 'Packed' ? 6 : 4
  const fits = (i: number, n: number) => fitsDay(profile, n, profile.wishes?.[i]?.when)
  const remember = (id: string, n: number) => {
    const item = getItem(id)
    used.add(venueKey(item))
    for (const i of remaining) if (fits(i, n) && wishes[i](item)) remaining.delete(i)
  }
  const refresh = previous && newActivities(profile, previous.profile)
  for (const [key, old] of Object.entries(previous?.days ?? {})) {
    const keep =
      only !== undefined
        ? +key !== only
        : old.stops.some((s) => s.locked) || (old.edited && (old.stops.length || !refresh))
    if (keep && +key <= count) {
      days[+key] = old
      for (const a of old.stops) if (a.id) remember(a.id, +key)
    }
  }
  const options = candidates(profile).filter((x) => {
    const value = normalized(x.name)
    if (!value || typeOf(x) === 'area' || x.id.startsWith('station/')) return false
    if (!eligible(x, profile)) return false
    const extra = fact(x)
    if (
      extra &&
      avoided &&
      [extra.label, ...extra.keywords.split(' ')].some((term) => avoided.includes(normalized(term)))
    )
      return false
    if (kids && ['nightclub', 'pub', 'jazz', 'blues'].includes(typeOf(x))) return false
    if (
      (excluded.area && within(x, excluded.area)) ||
      (excluded.food && serves(x, excluded.food)) ||
      excluded.themes.some((t) => themed(x, t))
    )
      return false
    return (
      !avoided ||
      (!avoided.includes(value) &&
        !value.includes(avoided) &&
        !(avoided.includes('restaurant') && x.kind === 'restaurant') &&
        !(avoided.includes('cafe') && x.kind === 'cafe'))
    )
  })
  const scored = options
    .map((item) => {
      const tag = category(item)
      let weight = interests.includes(tag) ? 950 : 0
      if (tag === 'Architecture' && categories.Architecture.includes(item.name)) weight += 400
      if (item.kind === 'theatre') weight += focused ? 90 : 260
      const must = wanted.includes(normalized(item.name)) && normalized(item.name).length > 3
      const local = !!area && within(item, area)
      const tags = themes.filter((t) => themed(item, t))
      if (
        item.kind === 'bar' &&
        !themes.includes('nightlife') &&
        !must &&
        !search(item) &&
        !wishes.some((match) => match(item))
      )
        return
      // An unclassified office is not an attraction simply because it is
      // close to a chosen area. Preserve specific and named requests.
      if (
        local &&
        !must &&
        !tags.length &&
        item.kind === 'landmark' &&
        !note(item)?.[1] &&
        !fact(item) &&
        !search(item) &&
        !wishes.some((match) => match(item))
      )
        return
      const matchFood =
        (!!food || mealTags.length > 0) &&
        foodTypes.has(item.kind) &&
        !treats.has(item.kind) &&
        (!food || serves(item, food)) &&
        mealTags.every((t) => tags.includes(t))
      const relevance = !area || local ? search(item) : 0
      const scores = !area || local ? wishes.map((match) => match(item)) : []
      // Suggest specialist listings only when the brief calls for them.
      if (
        item.id.startsWith('poi/') &&
        !must &&
        !relevance &&
        !scores.some(Boolean) &&
        !tags.length &&
        !(local && ['park', 'library', 'mural', 'historic_exterior', 'fieldhouse'].includes(item.kind))
      )
        return
      if (
        item.id.startsWith('visit/') &&
        !must &&
        !relevance &&
        !scores.some(Boolean) &&
        !interests.includes(tag)
      )
        return
      const dinner = (s?: string) =>
        item.kind === 'restaurant' && /\b(?:dinners?|supper|evenings?)\b/i.test(s ?? '')
      const evening =
        tag === 'Live music' ||
        ['nightclub', 'bar'].includes(typeOf(item)) ||
        (!!relevance && dinner(profile.theme)) ||
        scores.some((v, i) => v && dinner(profile.wishes?.[i].theme))
      if (evening && !tags.length && !must && !relevance && !scores.some(Boolean)) return
      if (!coreIds.has(item.id) && !tags.length && tag === 'Architecture') weight -= 100
      if (item.kind === 'restaurant') weight += 350
      weight += bookingFit(item, profile)
      if (local) weight += matchFood ? 35000 : 8500
      else if (area && !must && !evening && !relevance && !scores.some(Boolean)) {
        const center = centers[area]
        if (center) {
          const out = distance(center, item.point)
          if (out > (short ? 1800 : 3500)) return
          weight -= Math.round(out * 1.5)
        }
      }
      if (kids && family.has(typeOf(item))) weight += 4700
      if (must) weight += 100000
      return {
        item,
        weight,
        local,
        must,
        evening,
        tags,
        matchFood,
        relevance,
        scores,
        key: venueKey(item),
      }
    })
    .filter((x) => x !== undefined)
  // Check whole opening intervals before generating the day, including split shifts.
  function available(item: Item, day: number | undefined, timing: Timing, n: number) {
    const deadline = cutoff(timing)
    if (!eligible(item, profile, day)) return false
    const open = visitHours(item.id, day, profile, false, n)
    if (!open && !fact(item) && deadline - timing.start >= 120) return true
    const earliest = Math.max(timing.start, fact(item)?.earliest ?? 0)
    return fit(open, earliest, timeFor(item), deadline) !== undefined
  }
  // Anchor a day on an explicit request before choosing nearby supporting stops.
  const anchors = scored
    .filter(
      (x) => x.must || x.matchFood || x.tags.length || x.local || x.relevance || x.scores.some(Boolean),
    )
    .sort((a, b) => {
      const priority = (x: typeof a) =>
        x.weight +
        Number(x.matchFood || !!x.tags.length) * 13000 +
        x.relevance * 15000 +
        (x.matchFood && mealTags.length ? 18000 : 0)
      return priority(b) - priority(a)
    })
  // Only materialize days with distinct suggestions or edits. Long trips stay sparse.
  const blocked = (n: number) => {
    const t = travelWindow(profile, n, stays, previous?.days[n]?.timing)
    return cutoff(t) - t.start < 45
  }
  const travelDays = new Set(
    [1, count, ...stays.map((s) => s.from)].filter((n) => !days[n] && blocked(n)),
  )
  let unplanned = only ? 1 : Math.max(1, count - Object.keys(days).length - travelDays.size)
  for (let n = only ?? 1; n <= (only ?? count); n++) {
    if (days[n]) continue
    const custom = previous?.days[n]?.timing
    const timing = travelWindow(profile, n, stays, custom)
    if (cutoff(timing) - timing.start < 45) {
      if (only || n === count) break
      continue
    }
    const deadline = cutoff(timing)
    const slots = Math.min(
      typical,
      ((profile.travel?.arrival !== undefined && n === 1) ||
        (profile.travel?.departure !== undefined && n === count) ||
        (profile.travel?.checkIn !== undefined && stays.some((s) => s.from === n))) &&
        deadline - timing.start <= 300
        ? Math.max(1, Math.floor((deadline - timing.start) / 115))
        : typical,
      Math.max(1, Math.floor((deadline - timing.start + timing.buffer) / (65 + timing.buffer))),
    )
    const stops: Activity[] = []
    const last = stays.find((s) => s.from <= Math.max(1, n - 1) && s.until > Math.max(1, n - 1))?.id
    const end = stays.find((s) => s.from <= n && s.until > n)?.id
    let anchor = getItem(last ?? end ?? hotels[0].id)
    const weekday =
      profile.start && profile.start !== 'Flexible'
        ? new Date(after(profile.start, n - 1) + 'T12:00Z').getUTCDay()
        : undefined
    const eveningAt = (item: Item) =>
      fit(
        visitHours(item.id, weekday, profile, true, n),
        Math.max(timing.start, 1080),
        timeFor(item),
        deadline,
      )
    // Give each distinct request a turn before adding repeats. Allocate meals
    // to a meal slot and keep evening-only activities at the end of the day.
    const reserved = new Map<number, (typeof anchors)[number]>()
    const mealSlot = Math.min(slots - 1, pace === 'Relaxed' ? 1 : 2)
    const due = [...remaining].filter((i) => fits(i, n))
    const priority = (i: number) => {
      const when = profile.wishes?.[i]?.when
      return !when ? 2 : !fits(i, n + 1) ? 0 : 1
    }
    // Give each traveler a turn before assigning a second flexible request
    // to one person. Explicit dates keep priority.
    const counts = new Map<string, number>()
    profile.wishes?.forEach((w, i) => {
      const key = w.who?.toLowerCase().trim()
      if (key && !remaining.has(i)) counts.set(key, (counts.get(key) ?? 0) + 1)
    })
    const turns = profile.wishes?.map((w, i) => {
      const key = w.who?.toLowerCase().trim()
      if (!key || !due.includes(i)) return 0
      const spent = counts.get(key) ?? 0
      counts.set(key, spent + 1)
      return spent
    })
    due.sort((a, b) => priority(a) - priority(b) || (turns?.[a] ?? 0) - (turns?.[b] ?? 0))
    const daily = Math.max(
      due.filter((i) => priority(i) === 0).length,
      Math.ceil(remaining.size / unplanned),
    )
    unplanned--
    const coveredToday = new Set<number>()
    for (const index of due) {
      if (coveredToday.has(index) || reserved.size >= daily || reserved.size >= slots) continue
      let best: (typeof anchors)[number] | undefined
      for (const a of anchors) {
        if (
          !a.scores[index] ||
          seasonalMismatch(a.item, profile, n, profile.wishes![index].theme) ||
          used.has(a.key) ||
          [...reserved.values()].some((v) => v.key === a.key) ||
          !available(a.item, weekday, timing, n) ||
          (a.evening && (reserved.has(slots - 1) || eveningAt(a.item) === undefined))
        )
          continue
        if (
          !best ||
          a.scores[index] > best.scores[index] ||
          (a.scores[index] === best.scores[index] &&
            distance(a.item.point, anchor.point) - bookingFit(a.item, profile) <
              distance(best.item.point, anchor.point) - bookingFit(best.item, profile))
        )
          best = a
      }
      if (!best) continue
      const slot = best.evening
        ? slots - 1
        : isMeal(best.item) && !reserved.has(mealSlot)
          ? mealSlot
          : (Array.from({ length: slots }, (_, i) => i).find(
              (i) => !reserved.has(i) && i !== mealSlot,
            ) ?? mealSlot)
      reserved.set(slot, best)
      best.scores.forEach((score, i) => {
        if (score) coveredToday.add(i)
      })
      anchor = best.item
    }
    const reservedNames = new Set([...reserved.values()].map((a) => a.key))
    const focus =
      reserved.get(0) ??
      reserved.values().next().value ??
      anchors.find(
        (x) =>
          !used.has(x.key) &&
          !seasonalMismatch(x.item, profile, n, profile.theme ?? '') &&
          (!wishes.length || x.must || x.local || x.relevance || x.matchFood) &&
          !x.scores.some((v, i) => v && !fits(i, n)) &&
          available(x.item, weekday, timing, n) &&
          (!x.evening || eveningAt(x.item) !== undefined),
      )
    if (focus) anchor = focus.item
    const hub = anchor
    const localRadius = short ? 900 : profile.transport === 'Walk' ? 1850 : 3000
    // Reserve the strongest available theme match, even if it is tagged as
    // a café. Spread equally strong experiences over the remaining days.
    const highlight = !reserved.size && focus?.relevance ? focus : undefined
    const highlightSlot = highlight?.evening
      ? slots - 1
      : highlight && isMeal(highlight.item) && !treats.has(highlight.item.kind)
        ? Math.min(slots - 1, pace === 'Relaxed' ? 1 : 2)
        : 0
    const chosenKinds = new Map<string, number>()
    const covered = new Set<string>()
    const nightOut =
      (highlightSlot !== slots - 1 || !highlight || highlight.evening) &&
      anchors.some(
        (x) =>
          x.evening &&
          (!wishes.length || reservedNames.has(x.key) || !x.scores.some(Boolean)) &&
          !x.scores.some((v, i) => v && !fits(i, n)) &&
          !used.has(x.key) &&
          available(x.item, weekday, timing, n) &&
          eveningAt(x.item) !== undefined,
      )
    for (let i = 0; i < slots; i++) {
      const chosen = reserved.get(i)
      const night = chosen?.evening ?? (nightOut && i === slots - 1)
      const cafe = i === 0 && (foodie || pace === 'Packed') && outings.size < slots - 1
      const meal =
        (i === slots - 1 && slots > 1 && timing.start >= 840 && deadline >= 1155) ||
        i === (pace === 'Relaxed' ? 1 : 2) ||
        (pace === 'Packed' && i === slots - 1 && (foodie || interests.includes('Romance')))
      let choice: Item | undefined,
        best = -Infinity
      let reasons: string[] = []
      if (chosen) {
        choice = chosen.item
        reasons = chosen.tags
      } else
        for (const { item, weight, key, must, evening, tags, matchFood, relevance, scores } of scored) {
          if (
            scores.length &&
            (reservedNames.has(key) ||
              scores.some((v, i) => v && !fits(i, n)) ||
              (item.id.startsWith('poi/') && !must && scores.some(Boolean)) ||
              (n < count && !must && scores.some((score, index) => score && remaining.has(index))))
          )
            continue
          if (
            used.has(key) ||
            seasonalMismatch(item, profile, n, relevance ? (profile.theme ?? '') : '') ||
            evening !== night ||
            !available(item, weekday, timing, n) ||
            (night && eveningAt(item) === undefined)
          )
            continue
          if (highlight) {
            if (i === highlightSlot) {
              if (item !== highlight.item) continue
              choice = item
              reasons = tags
              break
            }
            if (item === highlight.item) continue
            if (n < count && relevance >= highlight.relevance && !must) continue
          }
          const preferred =
            night ||
            (cafe
              ? treats.has(item.kind)
              : meal
                ? isMeal(item) && !treats.has(item.kind)
                : !isMeal(item))
          if (!preferred && !must) continue
          let cost = distance(anchor.point, item.point)
          if (end && i === slots - 1) cost += distance(getItem(end).point, item.point) * 0.65
          // Avoid drifting across town through a series of nearby stops.
          // Explicit requests, booked stops and the return hotel still win.
          if (!must && !matchFood && !relevance && !tags.length && !scores.some(Boolean)) {
            const radius = distance(hub.point, item.point)
            cost += Math.max(0, radius - localRadius) * 2.5
          }
          const bonus = (matchFood ? 26000 : 0) + (tags.some((t) => !covered.has(t)) ? 16000 : 0)
          // Prefer related stops nearby. A weak association cannot justify a trip across town.
          const related = relevance && highlight && cost < 4500 ? Math.min(5400, relevance * 1800) : 0
          const target = Math.max(
            timing.start + i * Math.min(100, Math.floor((deadline - timing.start) / slots)),
            night ? 1080 : meal ? 720 : 0,
          )
          const open = visitHours(item.id, weekday, profile, false, n)
          const slot = open ? fit(open, target, timeFor(item), deadline) : undefined
          const availability = !open
            ? 0
            : slot === undefined
              ? -9000
              : 220 - Math.min((slot - target) * 34, 7000)
          const repeat = !must && !bonus && !relevance ? (chosenKinds.get(typeOf(item)) ?? 0) : 0
          const rank = weight + bonus + related + availability - repeat * 2200 - cost * (short ? 3 : 1)
          if (rank > best) {
            best = rank
            reasons = tags
            choice = item
          }
        }
      if (!choice) continue
      const kind = typeOf(choice)
      chosenKinds.set(kind, (chosenKinds.get(kind) ?? 0) + 1)
      for (const t of reasons) covered.add(t)
      stops.push({
        id: choice.id,
        duration: timeFor(choice),
        ...(night ? { time: eveningAt(choice) } : {}),
      })
      remember(choice.id, n)
      anchor = choice
    }
    if (custom) days[n] = { timing: custom, stops }
    else if (stops.length) days[n] = { stops }
    else break
  }
  return days
}

// Recover a single open day in a saved trip. No other day is regenerated,
// including days that have never been manually edited.
export function fillOpenDay(plan: Plan, n: number): Plan {
  if (!dayOK(n, plan.profile.days!) || plan.days[n]?.stops.length) return plan
  const days = buildDays(plan.profile, plan.stays, plan, n)
  if (!days[n]?.stops.length) return plan
  const result = { ...plan, days }
  const better = orderStops(result, n, true)
  if (better) days[n].stops = better.stops
  return result
}

export function themeNote(p: Trip, day?: Day, n = 1) {
  if (!day || day.edited) return ''
  const { area, food, themes } = preferences([...(p.interests ?? []), p.must].join(' '))
  const places = day.stops.flatMap((s) => (s.id ? [getItem(s.id)] : []))
  const found: string[] = [],
    missing: string[] = []
  const check = (label: string, has: boolean) => (has ? found : missing).push(label)
  const requests = wishMatchers(p)
  p.wishes?.forEach(
    (w, i) =>
      fitsDay(p, n, w.when) &&
      (p.days === 1 || w.when || places.some((x) => requests[i](x) > 0)) &&
      check(
        w.theme,
        places.some((x) => requests[i](x) > 0),
      ),
  )
  if (p.theme) {
    const score = themeMatcher(p)
    const pick = places.find((i) => score(i) > 0)
    check(p.theme, !!pick)
  }
  if (area)
    check(
      area,
      places.some((x) => within(x, area)),
    )
  const dining: string[] = themes.filter((t) => t === 'indoor seating' || t === 'outdoor seating')
  if (food)
    check(
      [display(food), ...dining].join(' with ') + (area ? ' in ' + area : ''),
      places.some(
        (x) => serves(x, food) && dining.every((t) => themed(x, t)) && (!area || within(x, area)),
      ),
    )
  for (const t of themes) {
    if ((food && dining.includes(t)) || p.wishes?.some((w) => preferences(w.theme).themes.includes(t)))
      continue
    if (t === 'live music' && themes.some((z) => z === 'jazz' || z === 'blues')) continue
    check(
      display(t),
      places.some((x) => themed(x, t)),
    )
  }
  return (
    (found.length ? 'Today · ' + found.join(' · ') + '. ' : '') +
    (missing.length ? 'Not matched today · ' + missing.join(' · ') + '. ' : '') +
    (places.some((x) => music.has(typeOf(x))) ? 'Check showtimes with the venue. ' : '')
  )
}
export function stopDetail(stop: PlaceRef) {
  if (!stop.id) return labelOf(stop)
  const item = getItem(stop.id)
  return fact(item)?.detail ?? (item.place ? summary(item) : category(item))
}
export function createPlan(profile: Trip, previous?: Plan, stayChange?: StayBlock[]): Plan {
  const count = profile.days!
  const currencyChanged = (previous?.profile.currency ?? 'USD') !== (profile.currency ?? 'USD')
  const staysEdited = stayChange !== undefined || previous?.staysEdited
  let stays =
    stayChange ??
    (previous && staysEdited
      ? previous.stays
          .filter((s) => s.from < count)
          .map((s) => ({ ...s, until: Math.min(s.until, count) }))
      : initialStays(profile))
  if (currencyChanged) stays = stays.map((s) => ({ ...s, rate: undefined }))
  const days = buildDays(profile, stays, previous)
  if (currencyChanged)
    for (const [key, d] of Object.entries(days))
      days[+key] = { ...d, stops: d.stops.map((s) => ({ ...s, price: undefined })) }
  const result: Plan = {
    profile,
    stays,
    staysEdited,
    days,
    allowances: currencyChanged ? undefined : previous?.allowances,
    title: previous?.title ?? 'My Chicago trip',
    flights: currencyChanged ? undefined : previous?.flights,
  }
  for (const [key, d] of Object.entries(days)) {
    if (d.edited) continue
    const better = orderStops(result, +key, true)
    if (better) d.stops = better.stops
  }
  const m = previous?.memory
  if (m && days[m.day] === previous?.days[m.day]) result.memory = m
  return result
}
export function chooseMode(plan: Plan, day: number, key: string, mode: Mode): Plan {
  const current = plan.days[day] ?? { stops: [] }
  const modes = { ...current.modes }
  const [a, b] = key.split('|')
  if (
    mode === 'walk' &&
    !regionalPair(a, b) &&
    !plan.profile.routeBy &&
    !plan.profile.noDrive &&
    !plan.profile.maxWalk
  )
    delete modes[key]
  else modes[key] = mode
  const detours = current.detours && { ...current.detours }
  if (detours && !isPriority(mode)) delete detours[key]
  return {
    ...plan,
    days: { ...plan.days, [day]: { ...current, modes, ...(detours && { detours }), edited: true } },
  }
}
export function plannedSlot(
  p: Plan,
  day: number,
  stop: Activity,
  i: number,
  ready: number,
  dow: number | undefined,
  timing: Timing,
) {
  const first = timing.start,
    deadline = cutoff(timing),
    pace = p.profile.pace
  const spacing = pace === 'Packed' ? 85 : pace === 'Relaxed' ? 165 : 125
  // Leave enough time for later stops, reducing optional gaps before
  // cutting into a visitor's breaks. Confirmed bookings always win.
  const gap = Math.min(spacing, (deadline - first) / Math.max(1, p.days[day].stops.length))
  const anchor = i ? 5 * Math.round((first + i * gap) / 5) : first
  const evening =
    stop.id && (music.has(typeOf(getItem(stop.id))) || typeOf(getItem(stop.id)) === 'nightclub')
  const target = Math.max(anchor, mealTarget(stop, i, timing), evening ? 1080 : 0)
  return slotFor(stop, ready, target, dow, deadline, p.profile, day)
}

export function schedule(
  p: Plan,
  day: number,
  lookup: typeof walkingLeg = walkingLeg,
  adjust?: (i: number, ready: number, at: number) => number | undefined,
) {
  const date = p.profile.start && p.profile.start !== 'Flexible' ? after(p.profile.start, day - 1) : ''
  const connections: (Connection | undefined)[] = []
  const occurrences = new Map<string, number>()

  const start = stayOn(p, day - 1),
    end = stayOn(p, day)
  let prev: PlaceRef | undefined = start
  const timing = dayTiming(p, day)
  const first = timing.start
  const deadline = cutoff(timing)
  const dow = localWeekday(p.profile.start, day)
  let next = first,
    minutes = 0,
    meters = 0,
    missing = 0
  const seen = new Set<string>()
  function travel(to: PlaceRef) {
    const from = prev?.id
    const pair = from + '|' + to.id
    const n = occurrences.get(pair) ?? 0
    occurrences.set(pair, n + 1)
    const key = pair + '|' + n
    // Existing plans keep their selected modes. For citywide legs start
    // with the requested mode so rail users do not need the driving graph.
    let initial: Mode = 'walk'
    if (regionalPair(from, to.id)) {
      if (p.profile.transport === 'Drive') initial = 'drive'
      else if (
        p.profile.wishes &&
        p.profile.transport === 'Flexible' &&
        p.profile.walking !== 'Long walks' &&
        from &&
        to.id &&
        distance(getItem(from).point, getItem(to.id).point) > 2200
      )
        initial = 'drive'
      else if (p.profile.transport === 'Bike') initial = 'bike'
      else if (
        (p.profile.transport === 'Public transit' &&
          from &&
          to.id &&
          distance(getItem(from).point, getItem(to.id).point) >
            (p.profile.walking === 'Short walks' ? 400 : 1200)) ||
        from?.startsWith('station/') ||
        to.id?.startsWith('station/')
      )
        initial = 'train'
    }
    const accessible = profileRequirements(p.profile).access
    const { routeBy, maxWalk, noDrive } = p.profile
    const smart =
      !!(
        routeBy ||
        noDrive ||
        maxWalk ||
        (p.profile.transport === 'Public transit' && (regionalPair(from, to.id) || accessible))
      ) && !!citywide?.routing?.bus
    if (noDrive && initial === 'drive') initial = 'walk'
    if (
      smart &&
      from &&
      to.id &&
      from !== to.id &&
      (initial === 'train' ||
        (initial === 'walk' &&
          distance(getItem(from).point, getItem(to.id).point) > Math.min(400, (maxWalk ?? 10) * 60)))
    )
      initial = routeBy ?? 'fastest'
    if (citywide && initial === 'train' && accessible) initial = 'access'
    const saved = p.days[day]?.modes?.[key]
    const avoid = p.days[day]?.detours?.[key]
    const selected = saved === 'drive' && noDrive ? undefined : saved
    let mode = selected ?? initial
    let leg = prev && lookup(from, to.id, mode, date, next, maxWalk, accessible, avoid)
    if (smart && !selected && mode === 'walk' && leg && maxWalk && leg.minutes > maxWalk) {
      mode = routeBy ?? 'least'
      leg = lookup(from, to.id, mode, date, next, maxWalk, accessible)
    }
    if (
      !selected &&
      (mode === 'train' || mode === 'access' || isPriority(mode)) &&
      !leg &&
      from &&
      to.id &&
      (p.profile.transport === 'Public transit' ||
        from.startsWith('station/') ||
        to.id.startsWith('station/')) &&
      trainUnavailable(from, to.id, date, next, mode, maxWalk, accessible)
    ) {
      const limit =
        maxWalk ??
        (p.profile.walking === 'Short walks' ? 10 : p.profile.walking === 'Long walks' ? 60 : 40)
      // Avoid loading a cross-city walking graph for an impossible transfer.
      if (
        !accessible &&
        distance(getItem(from).point, getItem(to.id).point) < Math.min(3300, limit * 80 + 150)
      ) {
        const walk = lookup(from, to.id, 'walk', date, next)
        if (walk && walk.minutes <= limit) {
          mode = 'walk'
          leg = walk
        }
      } else if (!isPriority(mode) && citywide?.routing?.bus && next < 1440) {
        mode = p.profile.walking === 'Short walks' ? 'least' : 'fastest'
        leg = lookup(from, to.id, mode, date, next, maxWalk, accessible)
      }
    }
    connections.push(
      from && to.id && from !== to.id
        ? {
            key,
            from,
            to: to.id,
            mode,
            date,
            departure: next,
            leg,
            trainFallback: !selected && (initial === 'train' || isPriority(initial)) && mode === 'walk',
            avoid,
          }
        : undefined,
    )
    if (prev && !leg) missing++
    if (leg) {
      minutes += leg.minutes
      meters += leg.meters
    }
    prev = to
    return leg
  }
  const stops = (p.days[day]?.stops ?? []).map((stop, i) => {
    const leg = travel(stop)
    const earliest = next + (leg?.minutes ?? 0)
    const ready = Math.ceil((earliest + (i ? timing.buffer : 0)) / 5) * 5
    let slot = plannedSlot(p, day, stop, i, ready, dow, timing)
    const adjusted = adjust?.(i, ready, slot.time)
    if (adjusted !== undefined && adjusted !== slot.time && !stop.locked)
      slot = plannedSlot(p, day, { ...stop, time: adjusted }, i, ready, dow, timing)
    const time = slot.time
    const warnings: string[] = []
    if ((i || start) && time < earliest) warnings.push('Too close to the previous stop')
    const moved = stop.id ? retiredSites.get(stop.id) : undefined
    if (moved) warnings.push(moved.reason)
    const caution = stop.id && date && calendarWarning(stop.id, date)
    if (caution) warnings.push(caution)
    if (stop.id && !suitableAge(getItem(stop.id), p.profile))
      warnings.push('Check age policy before visiting')
    if (time + stop.duration > 1440) warnings.push('Runs past midnight')
    if (stop.id) {
      const key = venueKey(getItem(stop.id))
      if (seen.has(key)) warnings.push('Repeated stop')
      seen.add(key)
    }
    next = Math.max(i ? next : 0, time + stop.duration + (stop.waitAfter ?? 0))
    if (stop.waitAfter && next > deadline) warnings.push('Delay exceeds your finish window')
    if (time < first) warnings.push('Before your day starts')
    if (time + stop.duration > deadline) warnings.push('Past your finish window')
    if (stop.id && seasonalMismatch(getItem(stop.id), p.profile, day, ''))
      warnings.push('Outside the confirmed season')
    if (slot.closed) warnings.push('Closed on this day')
    else if (slot.outside) warnings.push('Visit falls outside listed hours')
    return {
      stop,
      time,
      leg,
      warnings,
      hours: stop.id ? hoursLabel(stop.id, dow, p.profile.start, day) : '',
      outside: slot.outside,
    }
  })
  const back = end && prev && (stops.length || start !== end) ? travel(end) : undefined
  const finish = next + (back?.minutes ?? 0)
  const conflict = !!(back && finish > 1440)
  const legs = [...stops.map((s) => s.leg), back]
  return {
    stops,
    start,
    end,
    back,
    finish,
    timing,
    late: finish > deadline,
    flexUsed: finish > timing.end && finish <= deadline,
    minutes,
    meters,
    missing,
    conflict,
    connections,
    mixed: connections.some((c) => c && c.mode !== 'walk'),
    walkingMinutes: legs.reduce(
      (sum, l) => sum + (l?.mode ? (l.walkMinutes ?? 0) : (l?.minutes ?? 0)),
      0,
    ),
    longWalk:
      (!!p.profile.maxWalk || p.profile.walking === 'Short walks') &&
      legs.some((l) => l && (l.mode ? (l.walkMinutes ?? 0) : l.minutes) > (p.profile.maxWalk ?? 10)),
    paths: legs.flatMap((leg) => (leg?.points.length ? [leg.points] : [])),
  }
}
export function costOf(plan: Plan) {
  const p = plan.profile
  let activities = 0,
    lodging = 0,
    missing = 0
  for (const d of Object.values(plan.days))
    for (const a of d.stops) {
      if (a.price === undefined) missing++
      else activities += Math.round(a.price * 100) * (a.perPerson ? p.travelers! : 1)
    }
  for (const s of plan.stays) {
    if (s.rate !== undefined) lodging += Math.round(s.rate * 100) * (s.until - s.from)
    else if (p.lodging !== false) missing += s.until - s.from
  }
  if (p.lodging !== false) for (const r of gaps(plan.stays, p.days!)) missing += r.until - r.from
  if (p.flights && plan.flights === undefined) missing++
  const total =
    (activities +
      (p.lodging === false ? 0 : lodging) +
      (p.flights ? Math.round((plan.flights ?? 0) * 100) : 0)) /
    100
  const remaining = typeof p.budget === 'number' ? Math.round((p.budget - total) * 100) / 100 : undefined
  return { activities: activities / 100, lodging: lodging / 100, total, remaining, missing }
}

export { clock } from './hours.ts'
export function cash(n: number, p: Plan) {
  return n.toLocaleString('en-US', {
    style: 'currency',
    currency: p.profile.currency ?? 'USD',
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  })
}
