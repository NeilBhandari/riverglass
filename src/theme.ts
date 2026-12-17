import { after } from '../shared/stay.ts'
import { accessConflict, hasAll, hasTag, profileRequirements, requestedTags } from './venueInfo.ts'
import { additions } from './venues.ts'
import type { Trip } from '../shared/profile.ts'
import type { Item } from './discovery.ts'
import { areaOf, features, fold, typeOf, foodTypes } from './guide.ts'

// Curated evidence supplements OSM categories. Provider search ideas are never
// shown as facts, used as external links or accepted as map coordinates.
import { visitors, retiredSites, type Visitor as Fact } from './visitor.ts'
const evidence: Record<string, Fact> = {
  ...visitors,
  'way/210326664': {
    label: 'The Catcade',
    entry: 'Tickets',
    booking: 'Reserve ahead. Ages 12+. Bring at least one adult per two minors.',
    admissionUSD: 20,
    keywords: 'cat cafe cat rescue lounge kittens adoption felines arcade',
    preview: 'a cat café and rescue for ages 12+',
    duration: 60,
    earliest: 11 * 60,
    detail: 'Cat café and rescue · Ages 12+ · Reservations recommended',
    site: 'https://www.thecatcade.org/visitourcatcafe',
    minAge: 12,
  },
  'node/11167197705': {
    label: 'Tree House Cat Café',
    entry: 'Tickets',
    booking: 'Appointment required for the cats. Under 15s must bring an adult guardian.',
    keywords: 'cat cafe cat lounge rescue shelter adoption kittens felines',
    preview: 'reserve a visit to meet the cats',
    duration: 30,
    earliest: 10 * 60,
    closed: [1, 2],
    maxGroup: 4,
    detail: 'Reserve a cat visit · Up to 4 guests · Wed–Sun',
    site: 'https://treehouseanimals.org/cafe/',
  },
  'relation/5328430': {
    label: 'Lincoln Park Zoo',
    entry: 'Free entry',
    booking: 'General admission needs no reservation. Check seasonal hours.',
    keywords: 'lions snow leopards lynx wildlife animal exhibits',
    related: 'big cats felines',
    preview: 'big cats at the Pepper Family Wildlife Center',
    duration: 120,
    detail: 'See the big cats at the Pepper Family Wildlife Center.',
    site: 'https://www.lpzoo.org/visit/',
  },
}
for (const item of additions) evidence[item.id] = { ...item, label: item.name }
export function withChildren(p: Trip) {
  return p.travel?.youngest !== undefined
    ? p.travel.youngest < 18
    : !!p.interests?.includes('Family fun')
}
export function suitableAge(i: Item, p: Trip) {
  const f = fact(i)
  if (!f?.minAge) return true
  return p.travel?.youngest !== undefined ? p.travel.youngest >= f.minAge : !withChildren(p)
}
export function bookingFit(i: Item, p: Trip) {
  const v = fact(i)
  const access = p.access && profileRequirements(p).access && hasTag(i, 'Wheelchair access') ? 2400 : 0
  if (!v) return access
  // Known free entry gets more weight as the per-person daily budget shrinks.
  // Never compare USD reference costs directly with another currency.
  const usd = (p.currency ?? 'USD') === 'USD'
  const amount =
    typeof p.budget === 'number' ? p.budget / ((p.travelers ?? 1) * (p.days ?? 1)) : Infinity
  const lowBudget =
    (usd && amount <= 90) ||
    /\b(?:affordable|budget|cheap|free)\b/i.test([p.must, p.theme, ...(p.interests ?? [])].join(' '))
  return (
    access +
    Number(!!v.allAges && withChildren(p)) * 450 +
    (v.entry === 'Free entry' && lowBudget ? 650 : 0)
  )
}
// A seasonal facility can be unavailable even when its building is open.
export function seasonalMismatch(i: Pick<Item, 'id'>, p: Trip, day: number, q: string) {
  const info = fact(i)
  if (info?.season) {
    if (!p.start || p.start === 'Flexible') return true
    const date = after(p.start, day - 1)
    if (date < info.season[0] || date > info.season[1]) return true
  }
  const closed = info?.indoorMonths
  if (!closed || !p.start || p.start === 'Flexible' || !/\b(?:rooftop|terrace|outdoor|patio)\b/i.test(q))
    return false
  return closed.includes(Number(after(p.start, day - 1).slice(5, 7)))
}
export function suitsGroup(i: Item, requirements: ReturnType<typeof profileRequirements>) {
  if (requirements.access && accessConflict(i)) return false
  if (requirements.dietary.length && foodTypes.has(i.kind) && !hasAll(i, requirements.dietary))
    return false
  return true
}
export function eligible(i: Item, p: Trip, weekday?: number) {
  if (retiredSites.has(i.id)) return false
  if ((p.diet || p.access) && !suitsGroup(i, profileRequirements(p))) return false
  const info = fact(i)
  if (
    withChildren(p) &&
    !info?.allAges &&
    (['nightclub', 'pub', 'bar', 'jazz', 'blues'].includes(typeOf(i)) ||
      /\b(?:bar|tavern|pub|nightclub)\b/i.test(i.name))
  )
    return false
  if (!info) return true
  if (!suitableAge(i, p)) return false
  if (info.maxGroup && (p.travelers ?? 1) > info.maxGroup) return false
  return weekday === undefined || !info.closed?.includes(weekday)
}
export const fact = (i: Pick<Item, 'id'>) => (Object.hasOwn(evidence, i.id) ? evidence[i.id] : undefined)
const filler = new Set(
  'a an the i we me my our chicago trip tour day days getaway holiday vacation for with and of to about around centered themed theme lovers lover love enthusiasts enthusiast fans fan buffs buff who interested in like enjoy things places spots attractions visiting visit experience experiences something someone some somewhere find near nearby nice go fun explore seeing really cool please into want place favorite inspired obsessed people kids children adults activities activity do looking by loves enjoys weekend'.split(
    ' ',
  ),
)
const generic = new Set([
  'food',
  'restaurant',
  'cafe',
  'museum',
  'park',
  'art',
  'artwork',
  'gallery',
  'hotel',
  'market',
  'shop',
  'store',
  'bar',
  'club',
  'gym',
  'landmark',
  'building',
  'garden',
  'viewpoint',
  'historic',
  'local',
  'attraction',
  'theatre',
])
function words(text: string) {
  return fold(text)
    .split(' ')
    .filter((s) => s.length > 1 && !filler.has(s))
    .map((w) => normalizeTerm(w.replace(/ies$/, 'y').replace(/([^s])s$/, '$1')))
}
const terms = (s: string) => new Set(words(s))
const contains = (source: Set<string>, query: string[]) =>
  !!query.length && query.every((w) => source.has(w))
const animal = /\b(cats?|felines?|kitty|kitties|kittens?|lions?|tigers?|dogs?|puppies|animals?)\b/
const synonyms: Record<string, string> = {
  dining: 'restaurant',
  eatery: 'restaurant',
  feline: 'cat',
  kitty: 'cat',
  kitten: 'cat',
  puppy: 'dog',
  railway: 'railroad',
  sculpture: 'artwork',
  painting: 'artwork',
  arcades: 'arcade',
}
function normalizeTerm(w: string) {
  return Object.hasOwn(synonyms, w) ? synonyms[w] : w
}
function tokenize(item: Item, kind: string, known?: Fact) {
  const name = terms(item.name)
  const direct = terms(known?.keywords ?? '')
  const related = terms(known?.related ?? '')
  const full = new Set([...name, ...direct, ...related, ...words(kind + ' ' + features(item))])
  return { name, direct, related, full, kind, kindTerms: words(kind), features: features(item) }
}
const indexed = new WeakMap<object, ReturnType<typeof tokenize>>()
function tokens(item: Item, kind: string, known?: Fact) {
  const key = item.place ?? item
  let data = indexed.get(key)
  if (!data || data.kind !== kind || data.features !== features(item)) {
    data = tokenize(item, kind, known)
    indexed.set(key, data)
  }
  return data
}
// Related terms can broaden a search, but they can't establish a physical
// feature or food service missing from a listing.
export function requiredFeatures(theme: string) {
  const meal = /\b(?:dining|dinners?|lunch|breakfast|brunch|supper|restaurants?)\b/i.test(theme)
  const rooftop = /\broof[ -]?tops?\b/i.test(theme)
  if (!meal && !rooftop) return
  return (item: Item) => {
    const info = fact(item)
    if (meal && !info?.dinner && info?.entry !== 'Dining' && !foodTypes.has(item.kind)) return false
    return (
      !rooftop ||
      /\broof[ -]?tops?\b/i.test(item.name + ' ' + (info?.keywords ?? '') + ' ' + features(item))
    )
  }
}
export function themeMatcher(p: Trip) {
  const theme = fold(p.theme ?? '')
  const requiredPlace = requiredFeatures(theme)
  const required = requestedTags(theme)
  const tokensForTheme = words(theme)
  const core = [...new Set(tokensForTheme.filter((w) => tokensForTheme.length === 1 || w !== 'evening'))]
  const animalTheme = animal.test(theme)
  const avoid = fold(p.avoid ?? '')
  const hints = (p.searches ?? [])
    .map((s) => [...new Set(words(s))])
    .filter((q) => q.length && q.some((w) => !generic.has(w)))
  const distinctive = core.filter((w) => !generic.has(w))
  const shops = hints
    .filter((h) => h.at(-1) === 'store' || h.at(-1) === 'shop')
    .map((h) => h.slice(0, -1))
    .filter((h) => h.length)
  const avoidWords = terms(avoid)
  // Match whole words against the local record, never a model-supplied venue.
  return (item: Item) => {
    if (!core.length && !hints.length) return 0
    const known = fact(item)
    const kind = typeOf(item)
    if (!item.place || kind === 'area' || item.kind === 'hotel' || item.id.startsWith('station/'))
      return 0
    if (requiredPlace && !requiredPlace(item)) return 0
    if (!eligible(item, p) || (required.length && !hasAll(item, required))) return 0
    if (
      avoid &&
      (avoid.includes(fold(item.name)) ||
        fold(item.name).includes(avoid) ||
        avoid.includes(fold(kind)) ||
        (known && avoid.includes(fold(known.label))))
    )
      return 0
    // A tiger in a restaurant's name isn't evidence of an animal experience.
    if (animalTheme && !known && foodTypes.has(item.kind)) return 0
    const { name, direct, related, full, kindTerms } = tokens(item, kind, known)
    if (avoidWords.size && [...avoidWords].some((w) => full.has(w))) return 0
    if (
      animalTheme &&
      kind === 'artwork' &&
      /\b(?:cats?|felines?|kittens?|kitties)\b/.test(theme) &&
      /\b(?:lions?|tigers?|panther|leopard)\b/i.test(item.name) &&
      !/sea lion/i.test(item.name)
    )
      return 1
    const concept = hints.find((q) => contains(full, q))
    const exactType =
      !!core.length && kindTerms.length === core.length && core.every((w) => kindTerms.includes(w))
    if (exactType) return 6
    if (foodTypes.has(item.kind) && !known && !concept && core.length === 1 && generic.has(core[0]))
      return 0
    if (contains(name, distinctive) && distinctive.length < core.length)
      return contains(direct, core) ? 5.5 : 5
    if (shops.some((h) => h.every((w) => kindTerms.includes(w)))) return 4
    const directMatch = contains(name, core) || contains(direct, core)
    if (directMatch) return 5 + Number(!!concept) + (known && contains(direct, core) ? 0.5 : 0)
    if (contains(related, core)) return concept ? 4 : 3
    if (contains(full, core)) return 4
    // Compare the distinctive terms of a description against multiple fields.
    // Related suggestions require two independent pieces of local evidence.
    const overlap = (q: string[]) =>
      q.length > 1 && q.filter((w) => full.has(w)).length >= Math.max(2, Math.ceil(q.length * 0.66))
    if (distinctive.length >= 2 && overlap(distinctive)) return 2.75
    if (!concept && hints.some(overlap)) return 2.25
    if (concept)
      return (
        (hints.some((h) => h.length === kindTerms.length && h.every((w) => kindTerms.includes(w)))
          ? 3.5
          : 3) + Math.min(0.4, 0.2 * (hints.filter((h) => contains(full, h)).length - 1))
      )
    return 0
  }
}
export function describePlace(i: Item) {
  const info = fact(i)
  if (info) return info.label + ' (' + info.preview + ')'
  return [i.name, areaOf(i)].filter(Boolean).join(' in ')
}
