import type { Point } from './geo.ts'
// Polyline6 encodes signed deltas, latitude first. Riverglass uses [longitude, latitude].
export function decode(shape: string) {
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
