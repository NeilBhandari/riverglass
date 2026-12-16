import type { Point } from './geo.ts'

export type Source = { file: string; bytes: number }
type Asset = { show: () => void; dispose: () => void }
type Job = { dispose: () => void; step: (deadline: number) => boolean; show: () => void }
type Flight = { abort: AbortController; job?: Job }
export function tileAt([x, z]: Point, size: number) {
  return Math.floor(x / size) + '_' + Math.floor(z / size)
}

// The route is independent of detail. Give the exact landing cell priority,
// then the look-ahead point, then the rest of the viewport in distance order.
export function wantedTiles(
  sources: Record<string, Source>,
  size: number,
  center: Point,
  range: number,
  current?: Point,
  ahead?: Point,
) {
  if (range >= 1640) return []
  const wanted = new Set<string>()
  for (const p of [current, ahead, center])
    if (p) {
      const k = tileAt(p, size)
      if (sources[k]) wanted.add(k)
    }
  const [a, b] = center.map((x) => Math.floor(x / size))
  const near: { key: string; dist: number }[] = []
  for (let i = a - 1; i <= a + 1; i++)
    for (let j = b - 1; j <= b + 1; j++) {
      const key = i + '_' + j
      if (!sources[key]) continue
      const dist = Math.hypot(center[0] - (i + 0.5) * size, center[1] - (j + 0.5) * size)
      if (dist <= size * 0.72 + Math.min(range * 0.7, 565)) near.push({ key, dist })
    }
  for (const { key } of near.sort((a, b) => a.dist - b.dist)) wanted.add(key)
  return Array.from(wanted).slice(0, 7)
}

export function tileStream<T>(
  sources: Record<string, Source>,
  size: number,
  fetchTile: (file: string, signal: AbortSignal) => Promise<T>,
  prepare: (key: string, raw: T) => Job,
  limit = 9,
  strategy = { at: tileAt, select: wantedTiles, budget: 3, wide: 1640 },
) {
  const stats = {
    resident: 0,
    loading: 0,
    loaded: 0,
    released: 0,
    cancelled: 0,
    failed: 0,
    peak: 0,
    center: '',
    ready: [] as string[],
  }
  const cache = new Map<string, Asset>()
  const active = new Map<string, Flight>()
  const failures = new Map<string, number>()
  let settled = false
  let closed = false,
    wanted: string[] = [],
    last = ''
  function release(key: string) {
    cache.get(key)?.dispose()
    cache.delete(key)
    stats.released++
    stats.ready = [...cache.keys()]
    stats.resident = cache.size
  }
  function cancel(key: string) {
    const item = active.get(key)
    if (!item) return
    active.delete(key)
    item.abort.abort()
    item.job?.dispose()
    stats.cancelled++
    stats.loading = active.size
  }
  function failed(key: string, flight: Flight) {
    if (active.get(key) !== flight) return
    active.delete(key)
    flight.job?.dispose()
    failures.set(key, performance.now() + 15000)
    stats.failed++
    stats.loading = active.size
  }
  function update(center: Point, range: number, current?: Point, ahead?: Point) {
    if (closed) return
    const id =
      strategy.wide > 0 && range >= strategy.wide
        ? 'wide'
        : [
            strategy.at(center, size),
            Math.floor(center[0] / 50),
            Math.floor(center[1] / 50),
            Math.floor(range / 100),
            current && strategy.at(current, size),
            ahead && strategy.at(ahead, size),
          ].join('|')
    if (id === last && settled) return
    if (id !== last) {
      settled = false
      last = id
      stats.center = strategy.at(center, size)
      wanted = strategy.select(sources, size, center, range, current, ahead).slice(0, limit)
      for (const k of active.keys()) if (!wanted.includes(k)) cancel(k)
      for (const k of wanted) {
        const entry = cache.get(k)
        if (entry) {
          cache.delete(k)
          cache.set(k, entry)
        }
      }
      // A jump should never queue behind a speculative neighbor.
      if (wanted.length && !cache.has(wanted[0]) && !active.has(wanted[0]) && active.size >= 2)
        cancel([...active.keys()].at(-1)!)
    }
    for (const key of wanted) {
      if (active.size >= 2) break
      if (cache.has(key) || active.has(key) || (failures.get(key) ?? 0) > performance.now()) continue
      const flight: Flight = { abort: new AbortController() }
      active.set(key, flight)
      stats.loading = active.size
      fetchTile(sources[key].file, flight.abort.signal)
        .then((raw) => {
          if (active.get(key) === flight) flight.job = prepare(key, raw)
        })
        .catch(() => failed(key, flight))
    }
    // Slice extrusion across frames. A tile replaces its overview in one step.
    for (const key of wanted) {
      const flight = active.get(key)
      if (!flight?.job) continue
      try {
        if (!flight.job.step(performance.now() + strategy.budget)) break
        if (cache.size >= limit) release(cache.keys().next().value!)
        flight.job.show()
        cache.set(key, flight.job)
        active.delete(key)
        failures.delete(key)
        stats.ready = [...cache.keys()]
        stats.loaded++
        stats.loading = active.size
        stats.resident = cache.size
        stats.peak = Math.max(stats.peak, cache.size)
      } catch {
        failed(key, flight)
      }
      break
    }
    // Failed or pending requests must still be retried on later frames.
    settled = active.size === 0 && wanted.every((key) => cache.has(key))
  }
  function dispose() {
    closed = true
    for (const k of active.keys()) cancel(k)
    for (const k of cache.keys()) release(k)
  }
  return { stats, update, dispose }
}
