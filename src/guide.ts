import { gunzipSync, strFromU8 } from 'fflate'
import { citywide, readCity, extraPlaces } from './cityData.ts'
import {
  decodeInfo,
  extraId,
  replaceInfo,
  venueInfo,
  hasTag,
  requestedTags,
  hasAll,
  type Info,
} from './venueInfo.ts'
import { byId } from './venues.ts'
import type { Item } from './discovery.ts'
import areas from './data/areas.json' with { type: 'json' }
import { visitors, retiredSites } from './visitor.ts'
import { neighborhoods } from '../shared/areas.ts'

type Detail = [string, string, string, string, string?, string?, string?, string?, string?]
declare const __CENTRAL_HOURS__: Record<string, string> | null
const central = typeof __CENTRAL_HOURS__ === 'undefined' ? null : __CENTRAL_HOURS__
export const rawHours = (id: string) =>
  retiredSites.has(id) ? undefined : records[id]?.[4] || central?.[id]
let records: Record<string, Detail> = {}
let read: Promise<boolean> | undefined
let keywords = new Map<string, string>()
const addedText = new Map(
  [...byId].map(([id, v]) => [id, [v.area, v.address, v.keywords, v.related].join(' ').toLowerCase()]),
)
for (const [id, info] of Object.entries(visitors))
  addedText.set(id, [info.keywords, info.related].join(' '))
export const guideText = (id: string) =>
  (keywords.get(id) ?? '') + (addedText.has(id) ? ' ' + addedText.get(id) : '')
function* unpackGuide(raw: Uint8Array) {
  const table = JSON.parse(strFromU8(gunzipSync(raw)))
  if (!table || typeof table !== 'object' || Array.isArray(table)) throw Error('Invalid guide')
  const info = new Map<string, Info>()
  const index = new Map<string, string>()
  const additions = new Map<string, import('./geo.ts').Place>()
  let i = 0
  for (const id in table) {
    if (++i % 320 === 0) yield
    const row: Detail = table[id]
    if (
      !Array.isArray(row) ||
      ![4, 5, 6, 8, 9].includes(row.length) ||
      !row.every((s) => typeof s === 'string')
    )
      throw Error('Invalid guide')
    const data = row.length === 6 || row.length === 9 ? decodeInfo(row.at(-1)!) : undefined
    if (data) info.set(id, data)
    index.set(
      id,
      (row.slice(0, 4).join(' ') + (data ? ' ' + data.search : ''))
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/’/g, "'")
        .replaceAll('_', ' ')
        .toLowerCase(),
    )
    if (row.length < 8) continue
    const x = Number(row[6]),
      y = Number(row[7])
    if (!extraId.test(id) || !row[5] || !(x > -88.1 && x < -87.4 && y > 41.5 && y < 42.1))
      throw Error('Invalid place')
    additions.set(id, { id, name: row[5], type: row[1], point: [x, y], site: '' })
  }
  // Publish atomically so a failed or partial load never replaces saved pins.
  records = table
  replaceInfo(info)
  keywords = index
  for (const [id, place] of additions) extraPlaces.set(id, place)
}
export function installGuide(raw: Uint8Array) {
  for (const _step of unpackGuide(raw)) {
    /* synchronous fixtures */
  }
}
export async function installInSlices(raw: Uint8Array) {
  let end = performance.now() + 5
  for (const _step of unpackGuide(raw)) {
    if (performance.now() < end) continue
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    end = performance.now() + 5
  }
}
export function loadGuide() {
  if (!citywide) return Promise.resolve(false)
  return (read ??= readCity(citywide.guide, AbortSignal.timeout(6000))
    .then(async (bytes) => {
      await installInSlices(bytes)
      return true
    })
    .catch(() => {
      read = undefined
      return false
    }))
}
export const note = (i: Item) => records[i.id]
export const areaOf = (i: Item) => note(i)?.[0] || byId.get(i.id)?.area || ''
export const typeOf = (i: Item) => note(i)?.[1] || i.kind
export const cuisine = (i: Item) =>
  i.id.startsWith('poi/') && !foodTypes.has(i.kind) && i.kind !== 'bar' ? '' : note(i)?.[2] || ''
export const features = (i: Item) => (note(i)?.[2] || '') + ' ' + (venueInfo(i.id)?.search ?? '')
export const street = (i: Item) => note(i)?.[3] || byId.get(i.id)?.address || i.building?.address || ''
export const foodTypes = new Set([
  'cafe',
  'restaurant',
  'fast_food',
  'food_court',
  'ice_cream',
  'coffee',
  'bakery',
  'pub',
  'market',
])
export const treats = new Set(['cafe', 'bakery', 'ice_cream', 'coffee'])
// Only visitor-facing additions belong on the general browse screen.
const destinations = new Set([
  'bar',
  'pub',
  'community_centre',
  'fieldhouse',
  'events_venue',
  'exhibition_centre',
  'library',
  'public_bookcase',
  'memorial',
  'mural',
  'historic_exterior',
  'park',
])
export function browsable(i: Item) {
  return (
    !i.id.startsWith('poi/') || (!!note(i) && (destinations.has(i.kind) || !!venueInfo(i.id)?.source))
  )
}
const experiences = new Set([
  'bar',
  'events_venue',
  'community_centre',
  'fieldhouse',
  'exhibition_centre',
  'shelter_activity',
  'stationery_shop',
  'theatre',
  'cinema',
  'dance',
  'music_venue',
  'jazz',
  'blues',
  'nightclub',
  'bowling_alley',
  'boat_rental',
  'climbing',
  'escape_game',
  'miniature_golf',
  'water_park',
  'trampoline_park',
  'ice_rink',
  'amusement_arcade',
  'theme_park',
  'tour_operator',
])
export const music = new Set(['jazz', 'blues', 'music_venue'])
export const family = new Set([
  'zoo',
  'aquarium',
  'planetarium',
  'miniature_golf',
  'water_park',
  'trampoline_park',
  'amusement_arcade',
  'bowling_alley',
  'ice_rink',
  'theme_park',
])
export const outdoor = new Set(['park', 'nature_reserve', 'garden', 'beach'])
export const arts = new Set(['museum', 'gallery', 'arts_centre', 'artwork'])
export const sections = ['Food', 'Sights', 'Stays', 'Experiences'] as const
export type Section = (typeof sections)[number]
export function sectionOf(i: Item): Section | undefined {
  if (
    retiredSites.has(i.id) ||
    !i.place ||
    i.kind === 'bicycle_rental' ||
    typeOf(i) === 'area' ||
    i.id.startsWith('station/')
  )
    return
  if (i.kind === 'hotel') return 'Stays'
  if (typeOf(i) === 'pub' && !cuisine(i)) return 'Experiences'
  if (foodTypes.has(i.kind)) return 'Food'
  return experiences.has(typeOf(i)) ? 'Experiences' : 'Sights'
}
const names: Record<string, string> = {
  historic_exterior: 'Historic exterior',
  events_venue: 'Event venue',
  community_centre: 'Community center',
  public_bookcase: 'Book exchange',
  fast_food: 'Quick eats',
  jazz: 'Jazz club',
  blues: 'Blues club',
  cafe: 'Café',
  coffee: 'Coffee shop',
  miniature_golf: 'Mini golf',
  artwork: 'Public art',
  arts_centre: 'Arts center',
  area: 'Neighborhood',
  guest_house: 'Guest house',
}
export const display = (key: string) =>
  names[key] || key.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase())
export function summary(i: Item) {
  const kind = /\bcat caf[eé]\b/i.test(i.name) ? 'Cat café' : display(typeOf(i))
  const food = cuisine(i).split(', ')[0]
  return [food ? display(food) + ' · ' + kind : kind, areaOf(i)].filter(Boolean).join(' · ')
}
export const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
const areasByLength = [...Object.keys(areas), ...Object.keys(neighborhoods)].sort(
  (a, b) => b.length - a.length,
)
const aliases: Record<string, string> = {
  pizza: 'pizza',
  taco: 'mexican',
  tacos: 'mexican',
  sushi: 'sushi',
  'deep dish': 'pizza',
  bbq: 'barbecue',
  burgers: 'burger',
  ramen: 'ramen',
}
const cuisines = [
  'nepalese',
  'afghan',
  'argentinian',
  'armenian',
  'cantonese',
  'cajun',
  'colombian',
  'creole',
  'dominican',
  'eritrean',
  'hawaiian',
  'indonesian',
  'irish',
  'jamaican',
  'nigerian',
  'taiwanese',
  'sichuan',
  'soul food',
  'west african',
  'venezuelan',
  'guatemalan',
  'puerto rican',
  'salvadoran',
  'lao',
  'moroccan',
  'persian',
  'ukrainian',
  'portuguese',
  'dim sum',
  'dumplings',
  'hot pot',
  'mexican',
  'italian',
  'thai',
  'korean',
  'american',
  'chinese',
  'japanese',
  'indian',
  'mediterranean',
  'ethiopian',
  'vietnamese',
  'greek',
  'polish',
  'french',
  'caribbean',
  'lebanese',
  'pakistani',
  'filipino',
  'peruvian',
  'cuban',
  'spanish',
  'turkish',
  'german',
  'brazilian',
  'barbecue',
  'seafood',
  'vegan',
  ...Object.keys(aliases),
]
function includes(s: string, word: string) {
  return (' ' + s + ' ').includes(' ' + fold(word) + ' ')
}
const styles: [string, RegExp][] = [
  [
    'photography',
    /\b(photography|photogenic|photo (?:walks?|spots?|ops?)|taking (?:pictures|photos)|instagrammable)\b/,
  ],
  ['adventure', /\b(adventure|adventurous|adrenaline|thrill seeking|active getaway)\b/],
  [
    'sightseeing',
    /\b(sightseeing|first time|first visit|iconic (?:places|sights|attractions)|tourist attractions|must see sights)\b/,
  ],
  ['nightlife', /\b(nightlife|clubbing|nightclubs?|dance clubs?|party scene|going out at night)\b/],
  ['sports', /\b(sports|stadiums?|baseball|basketball|hockey|football)\b/],
  ['romance', /\b(romance|romantic|dates? night|couples? getaway|honeymoon|anniversary)\b/],
]
export function cuisinePhrase(query: string) {
  return cuisines.find((c) => includes(query, c))
}
export function preferences(text: string) {
  const q = fold(text)
  const area = areasByLength.find((a) => includes(q, a))
  const food = cuisinePhrase(q)
  const themes = [
    'outdoor seating',
    'indoor seating',
    'libraries',
    'library',
    'murals',
    'mural',
    'playgrounds',
    'playground',
    'historic exteriors',
    'memorials',
    'jazz',
    'blues',
    'live music',
    'musical',
    'comedy',
    'bowling',
    'climbing',
    'boat rental',
    'mini golf',
    'public art',
    'street art',
    'theatre',
    'theater',
    'movies',
    'escape room',
    'ice skating',
    'aquarium',
    'zoo',
    'museums',
    'museum',
    'parks',
    'beaches',
    'bakeries',
    'bakery',
    'coffee',
    'ice cream',
    'history',
    'architecture',
  ].filter((t) => includes(q, t))
  // Map conversational trip styles to the same labels used for venue selection.
  for (const [tag, pattern] of styles) if (pattern.test(q)) themes.push(tag)
  return { area, food: food && (aliases[food] ?? food), themes }
}
export type Preferences = ReturnType<typeof preferences>
export function within(i: Item, area: string) {
  if (!Object.hasOwn(neighborhoods, area)) return areaOf(i) === area
  const [x, y] = neighborhoods[area]
  return Math.hypot((x - i.point[0]) * 83000, (y - i.point[1]) * 111100) <= 1350
}
export const serves = (i: Item, food: string) =>
  foodTypes.has(i.kind) &&
  (includes(fold(cuisine(i)), food) || includes(fold(i.name), food) || hasTag(i, display(food)))
export function themed(i: Item, t: string): boolean {
  const kind = typeOf(i)
  if (t === 'outdoor seating' || t === 'indoor seating')
    return foodTypes.has(i.kind) && hasTag(i, display(t))
  if (t === 'libraries' || t === 'library') return kind === 'library'
  if (t === 'mural' || t === 'murals')
    return kind === 'mural' || (kind === 'artwork' && /mural/i.test(i.name))
  if (t === 'playgrounds' || t === 'playground') return kind === 'playground' || hasTag(i, 'Playground')
  if (t === 'historic exteriors') return kind === 'historic_exterior'
  if (t === 'memorials') return kind === 'memorial'
  if (t === 'photography')
    return (
      ['viewpoint', 'artwork', 'mural', 'beach', 'garden'].includes(kind) || themed(i, 'architecture')
    )
  if (t === 'adventure')
    return ['boat_rental', 'climbing', 'escape_game', 'ice_rink', 'water_park', 'theme_park'].includes(
      kind,
    )
  if (t === 'sightseeing')
    return (
      ['attraction', 'viewpoint'].includes(kind) || themed(i, 'architecture') || i.name === 'Cloud Gate'
    )
  if (t === 'nightlife') return kind === 'nightclub' || kind === 'bar' || music.has(kind)
  if (t === 'sports')
    return kind === 'stadium' || /wrigley field|united center|soldier field/i.test(i.name)
  if (t === 'romance') return ['garden', 'viewpoint', 'gallery', 'theatre', 'beach'].includes(kind)
  if (t === 'coffee') return kind === 'coffee' || kind === 'cafe'
  if (t === 'jazz' || t === 'blues') return kind === t
  if (t === 'live music')
    return (
      music.has(kind) || ['House of Blues', 'Blue Chicago', 'Jay Pritzker Pavilion'].includes(i.name)
    )
  if (t === 'comedy') return /comedy|second city|improv/i.test(i.name) && kind === 'theatre'
  if (t === 'museum' || t === 'museums') return kind === 'museum' || /\bmuseum\b/i.test(i.name)
  if (t === 'architecture')
    return (
      kind === 'historic_exterior' ||
      /architecture|willis tower|tribune tower|wrigley building|marina city|chicago theatre|aqua tower|london guarantee/i.test(
        i.name,
      )
    )
  if (t === 'history')
    return ['memorial', 'historic_exterior', 'historic'].includes(kind) || /histor(y|ic)/i.test(i.name)
  if (kind === 'mural' && ['public art', 'street art'].includes(t)) return true
  const map: Record<string, string> = {
    bowling: 'bowling_alley',
    movies: 'cinema',
    'escape room': 'escape_game',
    'public art': 'artwork',
    'street art': 'artwork',
    'mini golf': 'miniature_golf',
    'ice skating': 'ice_rink',
    parks: 'park',
    beaches: 'beach',
    bakeries: 'bakery',
    coffee: 'cafe',
    theater: 'theatre',
  }
  return kind === (map[t] ?? t.replaceAll(' ', '_'))
}
export function matching(q: string, items: Item[], hotel = false) {
  const { area, food, themes } = preferences(q)
  const constraints = requestedTags(q)
  const eat = /\b(food|dinner|meal|restaurant|lunch|brunch|restaurants)\b/i.test(q)
  const restaurant = /\brestaurants?\b/i.test(q)
  if (!area && !food && !themes.length && !constraints.length) return []
  return items.filter((i) => {
    if (area && !within(i, area)) return false
    if (hotel) return i.kind === 'hotel' && !!area
    if (!hasAll(i, constraints)) return false
    if (restaurant && i.kind !== 'restaurant') return false
    if (food && !serves(i, food)) return false
    if (eat && !foodTypes.has(i.kind)) return false
    if (themes.length) return themes.some((t) => themed(i, t))
    return !!sectionOf(i)
  })
}
