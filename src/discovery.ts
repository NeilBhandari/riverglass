import { type Point, type Building, type Place, title } from './geo.ts'
import { buildings, placeLinks, stops, local } from './district.ts'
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
for (const b of [...stops, ...buildings.values()]) items.set(b.id, structure(b))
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
export const getItem = (id: string) => items.get(id)!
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
    .replace(/\bthe bean\b|^bean$/g, 'cloud gate')
    .replace(/\bsears tower\b/g, 'willis tower')
}
export function results(filter: string) {
  const q = landmarkNames(filter.trim())
  return Array.from(items.values())
    .filter((i) => [i.name, i.building?.address, i.kind, i.id].join(' ').toLowerCase().includes(q))
    .sort(
      (a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)),
    )
}
const key = 'riverglass.saved.v1'
export function readSaved(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(ids) ? Array.from(new Set(ids.filter((id) => items.has(id)))) : []
  } catch {
    return []
  }
}
export function storeSaved(ids: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(ids))
    return true
  } catch {
    return false
  }
}
