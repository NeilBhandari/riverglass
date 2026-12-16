import { wallBase, wallTop } from './upstream/building_heights.js'
export type Point = [number, number]
export type Polygon = Point[][]
export type Volume = {
  id: string
  height: number | null
  levels: number | null
  base: number
  anchor: Point
  rings: Polygon[]
}
export type Building = Volume & {
  modeled?: boolean
  name: string
  address: string
  kind: string
  center: Point
  parts: Volume[]
}
export type Place = { id: string; type: string; point: Point; site: string; name: string }
export type City = {
  sha256: string
  coreSha256: string
  origin: Point
  bounds: [number, number, number, number]
  groundBounds?: [number, number, number, number]
  buildings: Building[]
  water: Polygon[]
  greens: Polygon[]
  bridges: Polygon[]
  trees: Point[]
  roads: [string, number | null, boolean, Point[]][]
  places: Place[]
}

// Local WGS84 tangent scale. x points east, y up, z south. Coordinates are lon, lat.
export function projection([lon, lat]: Point) {
  const rad = Math.PI / 180,
    phi = lat * rad,
    e2 = 0.0066943799901413165
  const w = Math.sqrt(1 - e2 * Math.sin(phi) ** 2)
  const sx = (6378137 * rad * Math.cos(phi)) / w,
    sy = (6378137 * rad * (1 - e2)) / w ** 3
  return {
    local: ([x, y]: Point): Point => [(x - lon) * sx, (lat - y) * sy],
    world: ([x, z]: Point): Point => [lon + x / sx, lat - z / sy],
  }
}

export function contains(rings: Polygon, [x, y]: Point) {
  function inside(ring: Point[]) {
    let yes = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i],
        [xj, yj] = ring[j]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) yes = !yes
    }
    return yes
  }
  return inside(rings[0]) && !rings.slice(1).some(inside)
}
export function associate(place: Place, buildings: Building[], overrides: Record<string, string> = {}) {
  const id = overrides[place.id]
  if (id) return buildings.find((b) => b.id === id)
  const explicit = buildings.find((b) => b.id === place.id)
  if (explicit) return explicit
  const candidates = buildings.filter((b) => b.rings.some((r) => contains(r, place.point)))
  return candidates.length === 1 ? candidates[0] : undefined
}

export function height(v: Volume) {
  return wallTop(v, v.levels || 4, 3)
}
export function extent(b: Building, v: Volume) {
  let top = height(v)
  // A parent outline may carry the maximum height while parts describe the setbacks.
  if (
    v === b &&
    b.parts.length > 1 &&
    Math.max(...b.parts.map(height)) >= top &&
    b.parts.some((p) => p.base === 0)
  ) {
    top = Math.min(
      top,
      b.levels ? b.levels * 3 : top,
      Math.max(3, Math.min(...b.parts.filter((p) => p.base === 0).map(height))),
    )
  }
  return { top, base: wallBase({ min_height: v.base }, top) }
}
export function crown(b: Building) {
  const peak = [...b.parts, b].sort((x, y) => extent(b, y).top - extent(b, x).top)[0]
  return {
    value: extent(b, peak).top,
    source: b.modeled
      ? 'Mapped or estimated height'
      : peak.height
        ? 'OSM height'
        : peak.levels
          ? 'Estimated from floors'
          : 'Display default',
    volume: peak,
  }
}
export function title(b: Building) {
  return (
    b.name ||
    b.address ||
    (b.kind === 'yes' ? 'Building' : b.kind[0].toUpperCase() + b.kind.slice(1).replaceAll('_', ' '))
  )
}
