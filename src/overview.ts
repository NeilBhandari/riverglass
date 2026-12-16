import type { City, Point, Polygon } from './geo.ts'
import type { ProxyShape } from './district.ts'
import type { Source } from './tileStream.ts'
import { gunzipSync, strFromU8 } from 'fflate'

export type Section = Pick<City, 'roads' | 'trees' | 'greens'> & {
  key: string
  blocks: Record<string, ProxyShape[]>
  infill: [string, Polygon[]][]
}
type Index = { size: number; treeCapacity: number; sections: Record<string, Source> }
declare const __OVERVIEW_INDEX__: Index
declare const __OVERVIEW_OFFLINE__: Record<string, string> | null

export const overviewIndex = typeof __OVERVIEW_INDEX__ === 'undefined' ? undefined : __OVERVIEW_INDEX__
const offline = typeof __OVERVIEW_OFFLINE__ === 'undefined' ? null : __OVERVIEW_OFFLINE__
const url = (file: string) => '/riverglass-overview/' + file
export function exportOverview() {
  if (!overviewIndex) return
  const sections = Object.values(overviewIndex.sections).map(({ file }) => [
    file,
    offline ? offline[file] : new URL(url(file), location.origin).href,
  ])
  return {
    index: overviewIndex,
    files: Object.fromEntries(sections),
    format: 'gzip JSON, base64 in the offline edition',
  }
}
export async function loadOverview(file: string, signal: AbortSignal): Promise<Uint8Array> {
  if (offline) {
    signal.throwIfAborted()
    return Uint8Array.from(atob(offline[file]), (c) => c.charCodeAt(0))
  }
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal.throwIfAborted()
  signal.addEventListener('abort', abort, { once: true })
  const timeout = setTimeout(abort, 12000)
  try {
    const response = await fetch(url(file), {
      signal: controller.signal,
      credentials: 'omit',
      redirect: 'error',
    })
    if (!response.ok) throw Error('Overview section unavailable')
    return new Uint8Array(await response.arrayBuffer())
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', abort)
  }
}
export function decodeOverview(key: string, raw: Uint8Array): Section {
  if (raw.length !== overviewIndex?.sections[key]?.bytes) throw Error('Incomplete section')
  const data = JSON.parse(strFromU8(gunzipSync(raw))) as Section
  if (data.key !== key) throw Error('Wrong section')
  return data
}
export function overviewAt([x, z]: Point, size: number) {
  return Math.floor(x / size + 0.5) + '_' + Math.floor(z / size + 0.5)
}

// A fixed 3x3 window keeps panning independent of the size of the city.
// Infinity means the skyline camera, whose opening view needs only the base.
export function wantedOverview(
  sources: Record<string, Source>,
  size: number,
  center: Point,
  range: number,
  current?: Point,
  ahead?: Point,
) {
  const key = overviewAt(center, size)
  if (!Number.isFinite(range) && key === '0_0') return []
  const out = new Set<string>()
  for (const point of [current, ahead, center]) {
    if (!point) continue
    const k = overviewAt(point, size)
    if (sources[k]) out.add(k)
  }
  const [cx, cz] = center
  const [a, b] = key.split('_').map(Number)
  const near: { key: string; dist: number }[] = []
  const radius = Math.min(size * 1.36, Math.max(420, range * 0.7))
  for (let x = a - 1; x <= a + 1; x++)
    for (let z = b - 1; z <= b + 1; z++) {
      const k = x + '_' + z
      if (!sources[k] || out.has(k)) continue
      const dx = Math.abs(cx - x * size),
        dz = Math.abs(cz - z * size)
      if (Math.hypot(Math.max(0, dx - size / 2), Math.max(0, dz - size / 2)) <= radius)
        near.push({ key: k, dist: Math.hypot(dx, dz) })
    }
  for (const entry of near.sort((a, b) => a.dist - b.dist)) out.add(entry.key)
  return [...out]
}
