import { additions } from './venues.ts'
import type { Trip } from '../shared/profile.ts'
import type { Item } from './discovery.ts'
import { areaOf, features, fold, typeOf, foodTypes } from './guide.ts'

// Curated evidence supplements OSM categories. Provider search ideas are never
// shown as facts, used as external links or accepted as map coordinates.
type Fact = {
  label: string
  keywords: string
  detail: string
  site: string
  minAge?: number
  related?: string
  preview: string
  duration: number
  earliest?: number
  closed?: number[]
  maxGroup?: number
}
const evidence: Record<string, Fact> = {
  'way/210326664': {
    label: 'The Catcade',
    keywords: 'cat cafe cat rescue lounge kittens adoption felines arcade',
    preview: 'a cat café and rescue for ages 12+',
    duration: 55,
    earliest: 11 * 60,
    detail: 'Cat café and rescue · Ages 12+ · Reservations recommended',
    site: 'https://www.thecatcade.org/',
    minAge: 12,
  },
  'node/11167197705': {
    label: 'Tree House Cat Café',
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
    keywords: 'lions snow leopards lynx wildlife animal exhibits',
    related: 'big cats felines',
    preview: 'big cats at the Pepper Family Wildlife Center',
    duration: 120,
    detail: 'See the big cats at the Pepper Family Wildlife Center.',
    site: 'https://www.lpzoo.org/exhibits/pepper-family-wildlife-center/',
  },
}
for (const item of additions) evidence[item.id] = { ...item, label: item.name }
export function eligible(i: Item, p: Trip, weekday?: number) {
  const info = fact(i)
  if (
    p.interests?.includes('Family fun') &&
    (['nightclub', 'pub', 'bar', 'jazz', 'blues'].includes(typeOf(i)) ||
      /\b(?:bar|tavern|pub|nightclub)\b/i.test(i.name))
  )
    return false
  if (!info) return true
  if (info.minAge && p.interests?.includes('Family fun')) return false
  if (info.maxGroup && (p.travelers ?? 1) > info.maxGroup) return false
  return weekday === undefined || !info.closed?.includes(weekday)
}
export const fact = (i: Pick<Item, 'id'>) => (Object.hasOwn(evidence, i.id) ? evidence[i.id] : undefined)
const filler = new Set(
  'a an the i we me my our chicago trip tour day days getaway holiday vacation for with and of to about around centered themed theme lovers lover love enthusiasts enthusiast fans fan buffs buff who interested in like enjoy things places spots attractions visiting visit experience experiences'.split(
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
export function themeMatcher(p: Trip) {
  const theme = fold(p.theme ?? '')
  const core = words(theme)
  const animalTheme = animal.test(theme)
  const avoid = fold(p.avoid ?? '')
  const hints = (p.searches ?? []).map(words).filter((q) => q.length && q.some((w) => !generic.has(w)))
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
    if (!eligible(item, p)) return 0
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
    if (contains(name, distinctive) && distinctive.length < core.length) return 5
    if (shops.some((h) => h.every((w) => kindTerms.includes(w)))) return 4
    const directMatch = contains(name, core) || contains(direct, core)
    if (directMatch) return 5 + Number(!!concept)
    if (contains(related, core)) return concept ? 4 : 3
    if (contains(full, core)) return 4
    if (concept)
      return hints.some((h) => h.length === kindTerms.length && h.every((w) => kindTerms.includes(w)))
        ? 3.5
        : 3
    return 0
  }
}
export function describePlace(i: Item) {
  const info = fact(i)
  if (info) return info.label + ' (' + info.preview + ')'
  return [i.name, areaOf(i)].filter(Boolean).join(' in ')
}
