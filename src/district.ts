import directory from './data/neighborhoods.json' with { type: 'json' }
import data from './data/chicago.json' with { type: 'json' }
import { projection, associate, type City, type Place } from './geo.ts'
export const city = data as unknown as City
export const { local, world } = projection(city.origin)
export const buildings = new Map(city.buildings.map((b) => [b.id, b]))
// Each compact record carries OSM identity, a label point and a rotated
// bounding box. Detailed rings and setbacks stay in the individual tile.
type Block = [
  id: string,
  name: string,
  kind: string,
  address: string,
  lon: number,
  lat: number,
  height: number | null,
  levels: number | null,
  x: number,
  z: number,
  width: number,
  depth: number,
  angle: number,
]
export const neighborhoods = directory as unknown as {
  sha256: string
  size: number
  links: Record<string, string>
  tiles: Record<string, { file: string; bytes: number; boxes: Block[] }>
}
export const placesByBuilding = new Map<string, Place[]>()
// Bin actual footprint bounds. Only inspect nearby outlines when matching
// places, preserving courtyard and overlapping-footprint checks.
const cells = new Map<string, typeof city.buildings>()
const cell = (v: number) => Math.floor(v / 120)
for (const b of city.buildings) {
  let west = Infinity,
    east = -Infinity,
    south = -Infinity,
    north = Infinity
  for (const polygon of b.rings)
    for (const point of polygon[0]) {
      const [x, z] = local(point)
      west = Math.min(west, x)
      east = Math.max(east, x)
      north = Math.min(north, z)
      south = Math.max(south, z)
    }
  for (let x = cell(west); x <= cell(east); x++)
    for (let z = cell(north); z <= cell(south); z++) {
      const key = x + ',' + z
      if (!cells.has(key)) cells.set(key, [])
      cells.get(key)!.push(b)
    }
}
for (const { boxes } of Object.values(neighborhoods.tiles)) {
  for (const [id, name, kind, address, lon, lat, height, levels] of boxes) {
    const center: [number, number] = [lon, lat]
    buildings.set(id, {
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
    })
  }
}
export const placeLinks = city.places.map((place) => {
  const [x, z] = local(place.point)
  const building =
    buildings.get(place.id) ??
    buildings.get(neighborhoods.links[place.id]) ??
    associate(place, cells.get(cell(x) + ',' + cell(z)) ?? [])
  if (building) placesByBuilding.set(building.id, [...(placesByBuilding.get(building.id) ?? []), place])
  return { place, building }
})
export const stops = ['way/124873919', 'way/147399567', 'relation/17460539', 'way/150407241'].map((id) =>
  buildings.get(id)!,
)
