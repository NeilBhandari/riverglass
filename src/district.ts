import directory from './data/neighborhoods.json' with { type: 'json' }
import data from './data/chicago.json' with { type: 'json' }
import { projection, type City, type Place, type Building } from './geo.ts'
export const city = data as unknown as City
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
  tiles: Record<
    string,
    Omit<Directory['tiles'][string], 'boxes'> & {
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
  >
}
export function expandDirectory(data: Directory | Packed): Directory {
  if (!('streets' in data)) return data
  const { streets, tiles, ...rest } = data
  const records: Directory['tiles'] = {}
  for (const [key, { columns, ...tile }] of Object.entries(tiles)) {
    const [ids, names, kinds, numbers, addresses, xs, ys, heights, levels] = columns
    let ref = 0,
      x = 0,
      y = 0
    const boxes: Block[] = ids.map((delta, k) => {
      ref += delta
      x += xs[k]
      y += ys[k]
      const id = ref > 0 ? 'way/' + ref : 'relation/' + -ref
      const street = streets[addresses[k]]
      const address = numbers[k] ? numbers[k] + ' ' + street : street
      return [id, names[k], kinds[k], address, x / 1e7, y / 1e7, heights[k], levels[k]]
    })
    records[key] = { ...tile, boxes }
  }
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
  size: downtown.size + blocks.size,
  get(id: string): Building | undefined {
    const b = blocks.get(id)
    if (!b) return downtown.get(id)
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
