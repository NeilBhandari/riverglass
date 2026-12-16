import * as T from 'three'
import type { Point } from './geo.ts'

// Global street and building silhouettes stay visible. Fine roof outlines
// have a separate lifetime, with the current district as an in-memory source.
const size = 180
export const tileKey = ([x, z]: Point) => Math.floor(x / size) + ',' + Math.floor(z / size)
export function detailWindow(camera: Point, range: number, current?: Point, ahead?: Point) {
  const keys = new Set<string>()
  const [x, z] = camera.map((v) => Math.floor(v / size))
  const radius = Math.max(1, Math.ceil((range * 0.68) / size))
  for (let i = x - radius; i <= x + radius; i++)
    for (let j = z - radius; j <= z + radius; j++) keys.add(i + ',' + j)
  if (current) keys.add(tileKey(current))
  if (ahead) keys.add(tileKey(ahead))
  return keys
}
export function detailTiles(scene: T.Scene, material: T.LineBasicMaterial) {
  const source = new Map<string, number[]>()
  const live = new Map<string, T.LineSegments>()
  const stats = { resident: 0, loaded: 0, released: 0 }
  let windowKey = ''
  function add(center: Point) {
    const key = tileKey(center)
    let lines = source.get(key)
    if (!lines) {
      lines = []
      source.set(key, lines)
    }
    return lines
  }
  function update(camera: Point, range: number, current?: Point, ahead?: Point) {
    const wide = range >= 680
    const id = wide
      ? 'wide'
      : [
          tileKey(camera),
          Math.ceil((range * 0.68) / size),
          current && tileKey(current),
          ahead && tileKey(ahead),
        ].join('|')
    if (id === windowKey) return
    windowKey = id
    // Keep the wide view at one draw call, as in the original district.
    const wanted = wide ? ['overview'] : detailWindow(camera, range, current, ahead)
    const keep = new Set(wanted)
    for (const [key, mesh] of live) {
      if (keep.has(key)) continue
      scene.remove(mesh)
      mesh.geometry.dispose()
      live.delete(key)
      stats.released++
    }
    for (const key of keep) {
      const vertices = wide ? [...source.values()].flat() : source.get(key)
      if (live.has(key) || !vertices?.length) continue
      const geometry = new T.BufferGeometry()
      geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
      const mesh = new T.LineSegments(geometry, material)
      mesh.name = 'Roof detail ' + key
      scene.add(mesh)
      live.set(key, mesh)
      stats.loaded++
    }
    stats.resident = live.size
  }
  return { add, update, stats }
}
