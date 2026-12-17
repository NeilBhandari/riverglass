import { useEffect, useMemo, useReducer } from 'react'
import {
  citywide,
  cityPlaces,
  guideAdditions,
  cityUrl,
  cityFiles,
  extraPlaces,
  streetApproaches,
} from './cityData.ts'
import WalkingWorker from './walking.worker.ts?worker&inline'
import { isPriority } from '../shared/profile.ts'
import type { Mode, Pair, Walk, WalkIndex } from './walkEngine.ts'

declare const __WALK_INDEX__: WalkIndex
declare const __WALK_EMBEDDED__: Record<string, string> | null
const index = __WALK_INDEX__
const embedded = __WALK_EMBEDDED__
const regionFiles = new Set<string>()
const regionalIds = new Set(cityPlaces.map((p) => p.id))
if (citywide) {
  const r = citywide.routing
  // Appended guide listings have no position in the prebuilt route tables.
  index.regional = {
    ...r,
    ids: [...Object.keys(index.anchors), ...regionalIds],
    pins: guideAdditions.map(({ id, point }) => [id, streetApproaches.get(id) ?? point]),
  }
  for (const item of guideAdditions) regionalIds.add(item.id)
  for (const f of [r.access, r.rail, r.road, r.walk, r.bus, r.entries, ...Object.values(r.near)])
    if (f) regionFiles.add(f)
}
export const coreIds = new Set(index.ids)
export const routedIds = [...new Set([...index.ids, ...Object.keys(index.anchors), ...regionalIds])]
const allowed = new Set([...index.cells, ...index.rows, ...Object.values(index.modes ?? {})])
const ready = new Map<string, Walk | undefined>()
// Current paths are pinned by the active sheet and route player. Bound the
// extra geometry kept for revisiting old days, including alternate CTA legs.
const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
const pointLimit = memory && memory <= 2 ? 20000 : memory && memory <= 4 ? 35000 : 80000
let points = 0
type Result = { walk?: Walk; failed?: boolean }
type Task = {
  id: number
  key: string
  cancel: AbortController
  listeners: Set<(result: Result) => void>
}
const tasks = new Map<number, Task>()
const waiting = new Map<string, Task>()
let worker: Worker | undefined,
  next = 0
export const walkStats = {
  requests: 0,
  bytes: 0,
  failed: 0,
  cells: 0,
  groups: 0,
  rows: 0,
  legs: 0,
  points: 0,
}
const urlFor = (file: string) =>
  new URL(regionFiles.has(file) ? cityUrl(file) : '/riverglass-walk/' + file, location.origin).href

export function exportNetwork() {
  return {
    index: { ...index, regional: undefined, modes: { roads: index.modes?.roads } },
    sections: Object.fromEntries(
      [...allowed]
        .filter((file) => file !== index.modes?.rail)
        .map((file) => [file, embedded ? embedded[file] : urlFor(file)]),
    ),
    format: 'gzip JSON, base64 in the offline edition',
  }
}

function finish(task: Task, result: Result) {
  tasks.delete(task.id)
  waiting.delete(task.key)
  task.cancel.abort()
  if (result.failed) walkStats.failed++
  else {
    ready.set(task.key, result.walk)
    points += result.walk?.points.length ?? 0
    while (ready.size > 128 || (points > pointLimit && ready.size > 1)) {
      const key = ready.keys().next().value!
      points -= ready.get(key)?.points.length ?? 0
      ready.delete(key)
    }
    walkStats.points = points
    walkStats.legs = ready.size
  }
  for (const listen of task.listeners) listen(result)
}
async function supply(target: Worker, task: Task, file: string, read: number) {
  if (citywide && /^bus-\d{1,3}-[a-f0-9]{16}\.bin$/.test(file)) regionFiles.add(file)
  const timeout = new AbortController()
  const timer = setTimeout(() => timeout.abort(), regionFiles.has(file) ? 45000 : 12000)
  const cancel = () => timeout.abort()
  task.cancel.signal.addEventListener('abort', cancel, { once: true })
  try {
    if (!allowed.has(file) && !regionFiles.has(file)) throw Error('Unknown walk section')
    if (embedded) {
      target.postMessage({ read, bytes: regionFiles.has(file) ? cityFiles?.[file] : embedded[file] })
      return
    }
    walkStats.requests++
    const response = await fetch(urlFor(file), {
      credentials: 'omit',
      signal: timeout.signal,
      redirect: 'error',
    })
    if (!response.ok) throw Error('Unavailable')
    const bytes = await response.arrayBuffer()
    if (!tasks.has(task.id)) return
    walkStats.bytes += bytes.byteLength
    target.postMessage({ read, bytes }, [bytes])
  } catch {
    if (tasks.has(task.id)) target.postMessage({ read })
  } finally {
    clearTimeout(timer)
    task.cancel.signal.removeEventListener('abort', cancel)
  }
}
function connect() {
  const target = new WalkingWorker()
  target.onmessage = ({ data }) => {
    const task = tasks.get(data.id)
    if (!task) return
    if (data.read) void supply(target, task, data.file, data.read)
    else {
      Object.assign(walkStats, data.stats)
      finish(task, data)
    }
  }
  target.onerror = () => {
    target.terminate()
    if (worker === target) worker = undefined
    for (const task of tasks.values()) finish(task, { failed: true })
  }
  target.postMessage({ index })
  return target
}
function subscribe(key: string, pair: Pair, listen: (r: Result) => void) {
  if (ready.has(key)) {
    listen({ walk: ready.get(key) })
    return () => {}
  }
  let task = waiting.get(key)
  if (!task) {
    task = { key, id: ++next, cancel: new AbortController(), listeners: new Set() }
    tasks.set(task.id, task)
    waiting.set(key, task)
    try {
      // Send only selected directory pins to the routing worker, once.
      if (index.regional?.pins)
        for (const id of [pair[0], pair[1]]) {
          if (regionalIds.has(id)) continue
          const place = extraPlaces.get(id)
          if (!place) continue
          regionalIds.add(id)
          index.regional.pins.push([id, place.point])
          worker?.postMessage({ pin: [id, place.point] })
        }
      worker ??= connect()
      worker.postMessage({ id: task.id, pair })
    } catch {
      finish(task, { failed: true })
      listen({ failed: true })
      return () => {}
    }
  }
  task.listeners.add(listen)
  return () => {
    task.listeners.delete(listen)
    if (!task.listeners.size && tasks.has(task.id)) {
      task.cancel.abort()
      tasks.delete(task.id)
      waiting.delete(key)
      worker?.postMessage({ cancel: task.id })
    }
  }
}

// Run the normal scheduler or edit preview synchronously against available
// legs. Only a committed React effect may request missing ones. Keep results
// for this calculation pinned even if another day's cache entry is evicted.
type Scope = { missing: Map<string, Pair>; results: Map<string, Result> }
let scope: Scope | undefined
// The first pass through a schedule only queues the train lookup. Wait for a
// definitive no-route result before requesting an alternative. A network error
// must remain retryable and must not silently change the mode.
export function trainUnavailable(
  from: string,
  to: string,
  date: string,
  departure: number,
  mode: Mode = 'train',
  maxWalk?: number,
  accessible?: boolean,
) {
  const key = [
    from,
    to,
    mode,
    date,
    departure,
    ...(isPriority(mode) ? [maxWalk, !!accessible] : []),
  ].join('|')
  const result = scope?.results.get(key)
  return result ? !result.failed && !result.walk : ready.has(key) && !ready.get(key)
}
export function walkingLeg(
  from?: string,
  to?: string,
  mode: Mode = 'walk',
  date = '',
  departure = 540,
  maxWalk?: number,
  accessible?: boolean,
  avoid?: string[],
): Walk | undefined {
  if (!from || !to) return
  if (from === to) return { minutes: 0, meters: 0, points: [] }
  if (
    (!Object.hasOwn(index.anchors, from) && !regionalIds.has(from) && !extraPlaces.has(from)) ||
    (!Object.hasOwn(index.anchors, to) && !regionalIds.has(to) && !extraPlaces.has(to))
  )
    return
  const pair: Pair = isPriority(mode)
    ? [from, to, mode, date, departure, maxWalk, !!accessible]
    : mode === 'train' || mode === 'bus' || mode === 'access'
      ? [from, to, mode, date, departure]
      : [from, to, mode]
  if (isPriority(mode) && avoid?.length) pair.push(avoid)
  const key = pair.join('|')
  if (scope?.results.has(key)) return scope.results.get(key)?.walk
  if (ready.has(key)) {
    const walk = ready.get(key)
    ready.delete(key)
    ready.set(key, walk)
    scope?.results.set(key, { walk })
    return walk
  }
  scope?.missing.set(key, pair)
}
// A multi-day preview only holds the routes of the calculation currently
// being evaluated. Re-run it when a departure changes or a fallback is needed.
export async function resolveWalking<T>(calculate: () => T, signal: AbortSignal): Promise<T> {
  const results = new Map<string, Result>()
  for (;;) {
    signal.throwIfAborted()
    const previous = scope,
      missing = new Map<string, Pair>()
    scope = { results, missing }
    let value: T
    try {
      value = calculate()
    } finally {
      scope = previous
    }
    if (!missing.size) return value
    await new Promise<void>((resolve, reject) => {
      const tasks = [...missing].slice(0, 8)
      let remaining = tasks.length
      const cancel: (() => void)[] = []
      let settled = false
      function finish(error?: Error) {
        if (settled) return
        settled = true
        signal.removeEventListener('abort', abort)
        for (const off of cancel) off()
        if (error) reject(error)
        else resolve()
      }
      function abort() {
        finish(new DOMException('Canceled', 'AbortError'))
      }
      signal.addEventListener('abort', abort, { once: true })
      for (const [key, pair] of tasks) {
        if (settled) break
        cancel.push(
          subscribe(key, pair, (result) => {
            if (result.failed) return finish(Error('Route unavailable'))
            results.set(key, result)
            if (!--remaining) finish()
          }),
        )
      }
    })
  }
}
export function useWalking<T>(calculate: () => T, enabled = true) {
  const [attempt, retry] = useReducer((n) => n + 1, 0)
  const [revision, refresh] = useReducer((n) => n + 1, 0)
  const results = useMemo(() => new Map<string, Result>(), [calculate, attempt])
  const { value, missing, failed } = useMemo(() => {
    const previous = scope,
      missing = new Map<string, Pair>()
    scope = { missing, results }
    try {
      return { value: calculate(), missing, failed: [...results.values()].some((r) => r.failed) }
    } finally {
      scope = previous
    }
  }, [calculate, results, revision])
  useEffect(() => {
    let pending = missing.size
    if (!pending || !enabled) return
    const unsubs = [...missing].map(([key, pair]) =>
      subscribe(key, pair, (r) => {
        results.set(key, r)
        if (--pending === 0) refresh()
      }),
    )
    return () => unsubs.forEach((fn) => fn())
  }, [missing, results, enabled])
  return { value, loading: missing.size > 0, failed, retry }
}
