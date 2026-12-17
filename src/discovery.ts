import { type Point, type Building, type Place, title } from './geo.ts'
import { themeMatcher } from './theme.ts'
import { visitors, retiredSites } from './visitor.ts'
import { guideText } from './guide.ts'
import { extraPlaces, saveCityBuildings } from './cityData.ts'
import { buildings, city, neighborhoods, placeLinks, stops, local } from './district.ts'
export type Item = {
  id: string
  name: string
  point: Point
  kind: string
  building?: Building
  place?: Place
}
export function structure(b: Building): Item {
  return {
    id: b.id,
    name: title(b),
    point: b.center,
    kind: b.kind === 'yes' ? 'Building' : b.kind.replaceAll('_', ' '),
    building: b,
  }
}
const items = new Map<string, Item>()
for (const b of [...stops, ...city.buildings]) items.set(b.id, structure(b))
for (const { place, building } of placeLinks) {
  items.set(place.id, {
    id: place.id,
    point: place.point,
    name: place.name,
    building,
    place,
    kind: place.type,
  })
}
export function getItem(id: string): Item {
  const known = items.get(id)
  if (known) return known
  const place = extraPlaces.get(id)
  if (place) return { id, place, name: place.name, kind: place.type, point: place.point }
  const b = buildings.get(id)
  return (b && structure(b))!
}
export const walkItems = stops.map((b) => getItem(b.id))
export const hotels = Array.from(items.values())
  .filter((i) => i.place?.type === 'hotel')
  .sort((a, b) => distance(a.point, stops[1].center) - distance(b.point, stops[1].center))
export function distance(a: Point, b: Point) {
  const [x, z] = local(a),
    [u, v] = local(b)
  return Math.hypot(x - u, z - v)
}
// Normalize common names consistently in the brief, search and edit requests.
export function landmarkNames(text: string) {
  return text
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\bohare\b/g, "o'hare")
    .replace(/\bthe bean\b|^bean$/g, 'cloud gate')
    .replace(/\bsears tower\b/g, 'willis tower')
}
const normalize = (s: string) =>
  s
    .replace(/’/g, "'")
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
type Entry = { id: string; name: string; text: string; kind: string }
let index: Entry[] | undefined
function directory() {
  if (index) return index
  const entries: Entry[] = []
  function add(id: string, name: string, address: string, kind: string) {
    entries.push({
      id,
      kind,
      name: normalize(name),
      text: normalize([name, address, kind, id].join(' ')),
    })
  }
  for (const item of items.values()) add(item.id, item.name, item.building?.address ?? '', item.kind)
  for (const { boxes } of Object.values(neighborhoods.tiles)) {
    for (const [id, name, type, address] of boxes) {
      if (items.has(id)) continue
      const kind = type === 'yes' ? 'Building' : type.replaceAll('_', ' ')
      add(id, name || address || kind, address, kind)
    }
  }
  return (index = entries)
}
// Page by ID so a common letter never creates tens of thousands of
// building and activity objects on the main thread.
export function searchIds(filter: string, activityCategory?: (item: Item) => string) {
  const q = normalize(landmarkNames(filter.trim()))
  const exact: string[] = [],
    prefix: string[] = [],
    rest: string[] = []
  for (const { id, name, text, kind } of directory()) {
    if (retiredSites.has(id)) continue
    if (activityCategory && kind === 'hotel') continue
    const item = items.get(id)
    if (!text.includes(q) && !(item && guideText(id).includes(q))) {
      if (!activityCategory) continue
      if (!(item ? normalize(activityCategory(item)) : 'architecture').includes(q)) continue
    }
    const list = name === q ? exact : name.startsWith(q) ? prefix : rest
    list.push(id)
  }
  if (q)
    for (const [id, item] of extraPlaces) {
      const name = normalize(item.name)
      if (name.includes(q) || guideText(id).includes(q))
        (name === q ? exact : name.startsWith(q) ? prefix : rest).push(id)
    }
  // Search the reviewed descriptions too, including phrases with reordered
  // words. Keep exact names first. Never scan every building a second time.
  if (q.length >= 4 && /\s/.test(q)) {
    const rank = themeMatcher({ theme: q })
    const related = Object.keys(visitors)
      .flatMap((id) => {
        const item = getItem(id)
        if (!item || exact.includes(id) || prefix.includes(id) || rest.includes(id)) return []
        const score = rank(item)
        return score > 0 ? [{ id, score }] : []
      })
      .sort((a, b) => b.score - a.score)
    if (related.length) return [...exact, ...prefix, ...related.map((i) => i.id), ...rest]
  }
  return [...exact, ...prefix, ...rest]
}
export const results = (filter: string) => searchIds(filter).map(getItem)
const key = 'riverglass.saved.v1'
export function readSaved(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(ids) ? Array.from(new Set(ids.filter((id) => !!getItem(id)))) : []
  } catch {
    return []
  }
}
export function storeSaved(ids: string[]) {
  try {
    saveCityBuildings(ids)
    localStorage.setItem(key, JSON.stringify(ids))
    return true
  } catch {
    return false
  }
}
