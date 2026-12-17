import { gunzipSync, strFromU8 } from 'fflate'
import type { Point, Place, Building } from './geo.ts'
import { additions } from './venues.ts'
import type { RegionalIndex } from './regionalRouting.ts'

declare const __CITY_PACK__: string | null
type Region = {
  backdrop: string
  guide: string
  sections: Record<string, [string, number]>
  places: [string, string, string, number, number][]
  nearby?: [string, string, string, number, number, Point?][]
  bounds: [number, number, number, number]
  buildings: number
  stations: number
  districts: [string, number]
  routing: Omit<RegionalIndex, 'ids'>
}
function decodeCity(raw: string): Region {
  const data = JSON.parse(strFromU8(gunzipSync(decode64(raw))))
  if (!data.columns) return data
  const {
    columns: [ids, names, types, x, y],
    ...region
  } = data
  region.places = ids.map((id: string, i: number) => [id, names[i], types[i], x[i], y[i]])
  return region
}
export const citywide: Region | undefined =
  typeof __CITY_PACK__ !== 'undefined' && __CITY_PACK__ ? decodeCity(__CITY_PACK__) : undefined
function decode64(s: string) {
  const raw = atob(s),
    out = new Uint8Array(raw.length)
  for (let i = 0; i < out.length; i++) out[i] = raw.charCodeAt(i)
  return out
}
export const cityPlaces: Place[] =
  citywide?.places.map(([id, name, type, x, y]) => ({
    id,
    name,
    type,
    site: '',
    point: [x, y] as Point,
  })) ?? []
// Added destinations use dynamic pins so existing Chicago anchor IDs never shift.
export const streetApproaches = new Map<string, Point>()
export const villagePlaces: Place[] = (citywide?.nearby ?? []).map(([id, name, type, x, y, street]) => {
  if (street) streetApproaches.set(id, street)
  return { id, name, type, point: [x, y], site: '' }
})
export const guideAdditions: Place[] = citywide ? [...additions, ...villagePlaces] : []
const outerIds = new Set([...cityPlaces, ...guideAdditions].map((p) => p.id))
// The extended directory is read with the guide, after the map starts.
export const extraPlaces = new Map<string, Place>()
export const regionalPair = (from?: string, to?: string) =>
  !!from &&
  !!to &&
  (outerIds.has(from) || outerIds.has(to) || extraPlaces.has(from) || extraPlaces.has(to))
export const cityFiles = (globalThis as { riverglassCity?: Record<string, string> }).riverglassCity
export const cityUrl = (file: string) => '/riverglass-city/' + file
export async function readCity(file: string, signal: AbortSignal) {
  signal.throwIfAborted()
  if (cityFiles) return decode64(cityFiles[file])
  const response = await fetch(cityUrl(file), {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    credentials: 'omit',
    redirect: 'error',
  })
  if (!response.ok) throw Error('Neighborhood unavailable')
  return new Uint8Array(await response.arrayBuffer())
}
export function exportCity() {
  if (!citywide) return
  const { rail: _rail, bus: _bus, entries: _entries, ...net } = citywide.routing
  const files = [
    citywide.backdrop,
    citywide.guide,
    net.walk,
    net.road,
    net.access,
    ...Object.values(net.near),
    citywide.districts[0],
    ...Object.values(citywide.sections).map(([name]) => name),
  ]
  return {
    ...citywide,
    routing: net,
    places: [...cityPlaces.filter((p) => !p.id.startsWith('station/')), ...guideAdditions],
    files: Object.fromEntries(
      files.map((file) => [
        file,
        cityFiles ? cityFiles[file] : new URL(cityUrl(file), location.origin).href,
      ]),
    ),
  }
}
// Full records are built only when a building is picked. Keep saved items
// usable across reloads without downloading an address directory at startup.
const picked = new Map<string, Building>()
export const cityBuilding = (id: string) => picked.get(id)
export function keepBuilding(b: Building) {
  picked.set(b.id, b)
}
const key = 'riverglass.city.picks.v1'
export function saveCityBuildings(ids: string[]) {
  if (!citywide) return
  const extra = ids.map((id) => picked.get(id)).filter(Boolean)
  if (extra.length) localStorage.setItem(key, JSON.stringify(extra))
  else localStorage.removeItem(key)
}
if (citywide)
  try {
    for (const b of JSON.parse(localStorage.getItem(key) ?? '[]')) {
      if (
        typeof b?.id === 'string' &&
        /^(way|relation)\/\d+$/.test(b.id) &&
        typeof b.name === 'string' &&
        typeof b.kind === 'string' &&
        typeof b.address === 'string' &&
        Array.isArray(b.center) &&
        b.center.length === 2 &&
        b.center.every(Number.isFinite) &&
        Number.isFinite(b.height)
      ) {
        keepBuilding({ ...b, anchor: b.center, base: 0, levels: null, parts: [], rings: [] })
      }
    }
  } catch {
    /* Storage may be unavailable. */
  }
