import type { Item } from './discovery.ts'
import type { Trip } from '../shared/profile.ts'
import { visitor } from './visitor.ts'

// Compact annotations travel with the lazy guide. External links are constructed
// from known sources and numeric IDs, never arbitrary text in imported trips.
export const extraId = /^poi\/(node|way|library|park|fieldhouse|landmark|mural)\/\d{1,19}$/
export const civicId = /^poi\/(library|park|fieldhouse|landmark|mural)\//
export type Info = {
  tags: string[]
  search: string
  source?: string
  url?: string
  tip?: string
  menu?: string
  accessSource?: string
}
const menus = new Map([
  ['node/5968013418', ['Vegan', 'Vegetarian']],
  ['node/10034726486', ['Vegan', 'Vegetarian']],
  ['way/163944704', ['Vegan', 'Vegetarian', 'Gluten-free']],
  ['way/210862931', ['Vegan', 'Vegetarian']],
  ['node/1719743443', ['Vegan', 'Vegetarian']],
  ['node/9396244906', ['Halal']],
  ['node/3575120598', ['Vegan', 'Vegetarian']],
  ['node/5441383176', ['Vegan', 'Vegetarian', 'Gluten-free']],
])
function includeMenus(base: Map<string, Info>) {
  for (const id of [
    'way/210308110',
    'way/143139313',
    'node/3575515095',
    'relation/15899437',
    'way/210537354',
    'node/8978674855',
    'node/3629670300',
    'node/3744841481',
    'way/209942973',
  ]) {
    const previous = base.get(id)
    if (previous?.tags.some((t) => t.includes('wheelchair access'))) continue
    base.set(id, {
      ...previous,
      tags: [...new Set([...(previous?.tags ?? []), 'Wheelchair access'])],
      search: [previous?.search, 'Wheelchair access'].filter(Boolean).join(' '),
      accessSource: visitor(id)?.accessSite ?? visitor(id)?.site,
    })
  }
  for (const [id, labels] of menus) {
    const info = base.get(id)
    const tags = [...new Set([...(info?.tags ?? []), ...labels])]
    base.set(id, {
      ...info,
      tags,
      search: [info?.search, ...labels].filter(Boolean).join(' '),
      menu: visitor(id)?.site,
      tip: 'Menu options only. Check ingredients directly.',
    })
  }
  return base
}
let notes = includeMenus(new Map<string, Info>())
export const replaceInfo = (next: Map<string, Info>) => {
  notes = includeMenus(next)
}
export const venueInfo = (id: string) => notes.get(id)
export function decodeInfo(data: string): Info {
  const tags = data.split('|')
  const ref = /^([a-z]+):(\d+)$/.exec(tags[0])
  if (ref) tags.shift()
  const search = tags.filter((t) => !t.startsWith('No ') && !t.startsWith('Limited ')).join(' ')
  const info: Info = { tags, search }
  if (!ref) return info
  const [, kind, id] = ref
  switch (kind) {
    case 'park':
    case 'fieldhouse':
      return {
        ...info,
        source: 'Chicago Park District',
        url:
          'https://www.chicagoparkdistrict.com/' +
          (kind === 'park' ? 'node/' + id : 'parks-facilities/fuller-fieldhouse'),
        tip: 'Check seasonal facilities and program times before visiting.',
      }
    case 'library':
      return {
        ...info,
        source: 'Chicago Public Library',
        url: 'https://www.chipublib.org/locations/' + id + '/',
        search: 'books reading public library',
        tip: 'Check the branch for temporary closures.',
      }
    case 'mural':
      return {
        ...info,
        source: 'Chicago Mural Registry',
        url: 'https://data.cityofchicago.org/d/we8h-apcf',
        search: 'public art street art mural murals',
        tip: 'Registry entry ' + id + '. The mural may have changed. Check visibility from the street.',
      }
    case 'landmark':
      return {
        ...info,
        source: 'Chicago Landmarks',
        url: 'https://data.cityofchicago.org/d/uct4-hrvh',
        search: 'historic architecture landmark history exterior',
        tip: 'Landmark L-' + id + '. View from a public sidewalk. Interior access is unknown.',
      }
    default:
      throw Error('Unknown venue source')
  }
}

export const dietLabels = ['Vegan', 'Vegetarian', 'Gluten-free', 'Halal', 'Kosher', 'Lactose-free']
const constraints = [
  ...dietLabels.map(
    (label) => [label, new RegExp('\\b' + label.replace('-', '[ -]?') + '\\b', 'i')] as const,
  ),
  [
    'Outdoor seating',
    /\b(?:outdoor (?:seating|dining|tables?)|patios?|dine outside|alfresco|al fresco)\b/i,
  ],
  ['Indoor seating', /\bindoor (?:seating|dining|tables?)\b/i],
  [
    'Wheelchair access',
    /\b(?:wheelchair|step[- ]free|no stairs|limited mobility|accessible (?:entrance|routes?))\b/i,
  ],
  ['Wi-Fi', /\bwi[- ]?fi\b/i],
] as const
export function requestedTags(text: string) {
  return constraints.filter(([, pattern]) => pattern.test(text)).map(([tag]) => tag)
}
export function withoutTags(text: string) {
  for (const [, pattern] of constraints) text = text.replace(pattern, ' ')
  return text
    .replace(/\b(?:accessible|access|options?|with|friendly)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
export function hasTag(item: Pick<Item, 'id'>, label: string) {
  return !!notes.get(item.id)?.tags.includes(label)
}
export function hasAll(item: Item, tags: string[]) {
  return tags.every((t) => hasTag(item, t))
}
// Identity for automatic suggestions. Keep distinct programs at one address.
const knownKeys = new WeakMap<object, string>()
export function venueKey(i: Item) {
  const owner = i.place ?? i
  let key = knownKeys.get(owner)
  if (!key) {
    const base = i.name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f’']/g, '')
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .replace(/^the /, '')
    key = base.replace(/ (?:chicago|inc|llc|ltd|chicago il)$/, '').trim() || base || i.id
    knownKeys.set(owner, key)
  }
  return key
}
const requirements = new WeakMap<
  Trip,
  { diet?: string; needs?: string; dietary: string[]; access: boolean }
>()
export function profileRequirements(p: Trip) {
  const saved = requirements.get(p)
  if (saved && saved.diet === p.diet && saved.needs === p.access) return saved
  const dietary = requestedTags(p.diet ?? '').filter((t) => dietLabels.includes(t))
  const access = requestedTags(p.access ?? '').includes('Wheelchair access')
  const result = { diet: p.diet, needs: p.access, dietary, access }
  requirements.set(p, result)
  return result
}
export function accessConflict(i: Item) {
  const tags = notes.get(i.id)?.tags
  return !!tags && (tags.includes('No wheelchair access') || tags.includes('Limited wheelchair access'))
}
export const guideOptions = {
  Food: [...dietLabels, 'Outdoor seating', 'Indoor seating', 'Wi-Fi', 'High chairs', 'Takeout'],
  Sights: [
    'Parks',
    'Playground',
    'Picnic tables',
    'Swimming pool',
    'Tennis',
    'Basketball',
    'Dog area',
    'Libraries',
    'Murals',
    'Historic exteriors',
  ],
  Experiences: ['Bars & pubs', 'Event venues', 'Community centers', 'Live music'],
  Stays: ['Wi-Fi'],
}
const filters: Record<string, string[]> = {
  Parks: ['park'],
  Playground: ['playground'],
  Libraries: ['library'],
  Murals: ['mural'],
  'Historic exteriors': ['historic_exterior'],
  'Bars & pubs': ['bar', 'pub'],
  'Event venues': ['events_venue'],
  'Community centers': ['community_centre', 'fieldhouse'],
  'Live music': ['music_venue', 'jazz', 'blues'],
}
export const matchesFilter = (i: Item, kind: string, filter: string) =>
  !filter ||
  hasTag(i, filter) ||
  (filter === 'Parks' && notes.get(i.id)?.source === 'Chicago Park District' && kind !== 'fieldhouse') ||
  (Object.hasOwn(filters, filter) && filters[filter].includes(kind))
