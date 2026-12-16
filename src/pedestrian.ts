import { streetIds, streetLeg } from './streetRouting.ts'
import { gunzipSync, strFromU8 } from 'fflate'
import data from './data/pedestrian.json' with { type: 'json' }
import type { Point } from './geo.ts'

type Row = ([seconds: number, meters: number, shape: string] | null)[]
const index = new Map(data.ids.map((id, i) => [id, i]))
const cache = new Map<number, Row>()

// Polyline6 encodes signed deltas, latitude first. Riverglass uses [longitude, latitude].
function decode(shape: string) {
  const points: Point[] = []
  let i = 0,
    lat = 0,
    lon = 0
  const delta = () => {
    let bits = 0,
      shift = 0,
      byte
    do {
      byte = shape.charCodeAt(i++) - 63
      bits |= (byte & 31) << shift
      shift += 5
    } while (byte >= 32)
    return bits & 1 ? ~(bits >>> 1) : bits >>> 1
  }
  while (i < shape.length) {
    lat += delta()
    lon += delta()
    points.push([lon / 1e6, lat / 1e6])
  }
  return points
}
export function walkingLeg(from?: string, to?: string) {
  if (!from || !to) return
  if (from === to) return { minutes: 0, meters: 0, points: [] as Point[] }
  const i = index.get(from),
    j = index.get(to)
  if (i === undefined || j === undefined) return streetLeg(from, to)
  // Only decompress rows needed by the currently displayed day.
  let row = cache.get(i)
  if (!row) {
    const bytes = Uint8Array.from(atob(data.rows[i]), (c) => c.charCodeAt(0))
    row = JSON.parse(strFromU8(gunzipSync(bytes))) as Row
    if (cache.size >= 16) cache.delete(cache.keys().next().value!)
    cache.set(i, row)
  }
  const entry = row[j]
  if (!entry) return
  return { minutes: Math.ceil(entry[0] / 60), meters: entry[1], points: decode(entry[2]) }
}

export const routedIds = [...new Set([...data.ids, ...streetIds])]
export const coreIds = new Set(data.ids)
