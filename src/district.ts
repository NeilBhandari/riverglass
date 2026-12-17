import { citywide, cityPlaces, cityBuilding, guideAdditions } from './cityData.ts'
import directory from './data/neighborhoods.json' with { type: 'json' }
import data from './data/chicago.json' with { type: 'json' }
import { projection, type City, type Point, type Place, type Building } from './geo.ts'
function unpackRing(ring: number[]): Point[] {
  let x = 0,
    y = 0
  const pts: Point[] = []
  for (let i = 0; i < ring.length; i += 2) {
    const a = ring[i],
      b = ring[i + 1]
    if (!Number.isInteger(a) || !Number.isInteger(b)) pts.push([a, b])
    else {
      x += a
      y += b
      pts.push([x / 1e7, y / 1e7])
    }
  }
  return pts
}
export function unpackSurfaces(polys: number[][][]): Point[][][] {
  return polys.map((poly) => poly.map(unpackRing))
}
type Streets = [string, number | null, boolean, number[]][]
export function unpackRoads(streets: Streets): City['roads'] {
  return streets.map(([type, width, bridge, path]) => [type, width, bridge, unpackRing(path)])
}
export const city = data as unknown as City & { surfaces?: number[][][][]; streets?: Streets }
if (city.streets) {
  city.roads = unpackRoads(city.streets)
  delete city.streets
}
if (city.surfaces) {
  const [water, greens, bridges] = city.surfaces.map(unpackSurfaces)
  Object.assign(city, { water, greens, bridges })
  delete city.surfaces
}
if (citywide) {
  city.bounds = citywide.bounds
  city.groundBounds = [
    citywide.bounds[0] - 0.01,
    citywide.bounds[1] - 0.01,
    citywide.bounds[2] + 0.01,
    citywide.bounds[3] + 0.01,
  ]
  city.places.push(...cityPlaces, ...guideAdditions)
}
export const { local, world } = projection(city.origin)
const downtown = new Map(city.buildings.map((b) => [b.id, b]))
// Keep identities and label points searchable while geometry loads.
export type ProxyShape = [
  index: number,
  x: number,
  z: number,
  width: number,
  depth: number,
  angle: number,
]
type Block = [
  id: string,
  name: string,
  kind: string,
  address: string,
  lon: number,
  lat: number,
  height: number | null,
  levels: number | null,
]
type Directory = {
  sha256: string
  size: number
  links: Record<string, string>
  tiles: Record<string, { file: string; bytes: number; boxes: Block[]; silhouette: ProxyShape[] }>
}
type Packed = Omit<Directory, 'tiles'> & {
  streets: string[]
  tiles: Record<string, Omit<Directory['tiles'][string], 'boxes'> & { count: number }>
  columns: [
    number[],
    string[],
    string[],
    number[],
    number[],
    number[],
    number[],
    (number | null)[],
    (number | null)[],
  ]
}
export function expandDirectory(data: Directory | Packed): Directory {
  if (!('streets' in data)) return data
  const { streets, tiles, columns, ...rest } = data
  const records: Directory['tiles'] = {}
  let k = 0
  for (const [key, { count, ...tile }] of Object.entries(tiles)) {
    const [ids, names, kinds, numbers, addresses, xs, ys, heights, levels] = columns
    let ref = 0,
      x = 0,
      y = 0
    const boxes: Block[] = []
    for (let i = 0; i < count; i++, k++) {
      ref += ids[k]
      x += xs[k]
      y += ys[k]
      const id = ref > 0 ? 'way/' + ref : 'relation/' + -ref
      const street = streets[addresses[k]]
      const address = numbers[k] ? numbers[k] + ' ' + street : street
      boxes.push([id, names[k], kinds[k], address, x / 1e7, y / 1e7, heights[k], levels[k]])
    }
    records[key] = { ...tile, boxes }
  }
  if (k !== columns[0].length) throw Error('Incomplete neighborhood index')
  return { ...rest, tiles: records }
}
export const neighborhoods = expandDirectory(directory as unknown as Directory | Packed)
export const placesByBuilding = new Map<string, Place[]>()
// Most map records will never be in view. Create rich objects only for
// active geometry, named destinations and search hits.
const blocks = new Map<string, Block>()
for (const { boxes } of Object.values(neighborhoods.tiles)) {
  for (const b of boxes) blocks.set(b[0], b)
}
export const buildings = {
  size: downtown.size + blocks.size + (citywide?.buildings ?? 0),
  get(id: string): Building | undefined {
    const b = blocks.get(id)
    if (!b) return downtown.get(id) ?? cityBuilding(id)
    const [, name, kind, address, lon, lat, height, levels] = b
    const center: [number, number] = [lon, lat]
    return {
      id,
      name,
      kind,
      address,
      center,
      height,
      levels,
      anchor: center,
      base: 0,
      parts: [],
      rings: [],
    }
  },
}
export const placeLinks = city.places.map((place) => {
  // The tile generator already matched each point against all footprints.
  const building = buildings.get(place.id) ?? buildings.get(neighborhoods.links[place.id])
  if (building) placesByBuilding.set(building.id, [...(placesByBuilding.get(building.id) ?? []), place])
  return { place, building }
})
export const stops = ['way/124873919', 'way/147399567', 'relation/17460539', 'way/150407241'].map((id) =>
  buildings.get(id)!,
)
