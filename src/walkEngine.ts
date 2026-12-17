import { regionalRouter, type RegionalIndex } from './regionalRouting.ts'
import { gunzipSync, strFromU8 } from 'fflate'
import type { Point } from './geo.ts'
import { roadRouter, expandRoads } from './roadRouting.ts'
import { railRouter } from './railRouting.ts'
import { decode } from './walkRow.ts'
import { isPriority, type Priority } from '../shared/profile.ts'

export type WalkIndex = {
  regional?: RegionalIndex
  modes?: { roads: string; rail: string }
  anchors: Record<string, number>
  ids: string[]
  cells: string[]
  corridors: number[][][]
  rows: string[]
  groupSize: number
  sha256: string
  coreSha256: string
}
export type Mode = 'walk' | 'drive' | 'bike' | 'train' | 'bus' | 'access' | Priority
export type RideStep = {
  /** Inclusive indices into this journey's points. Connectors outside these runs are on foot. */
  path: [number, number]
  vehicle: 'bus' | 'train'
  boardAt: number
  alightAt: number
  through?: boolean
  board: string
  alight: string
  stops: number
  transferMinutes?: number
  line: string
  from: string
  to: string
  approach: string
  entry?: string
  exit?: string
}
export type Walk = {
  accessible?: boolean
  choices?: Record<
    Priority,
    { minutes: number; walking: number; fare: number; changes: number; lines: string }
  >
  minutes: number
  meters: number
  points: Point[]
  mode?: Mode
  detail?: string
  walkMinutes?: number
  service?: string
  rides?: RideStep[]
  exitMinutes?: number
  approachMinutes?: number
  steps?: boolean
  waypoints?: { label: string; index: number }[]
}
export type Pair = [string, string, Mode?, string?, number?, number?, boolean?, string[]?]
type Row = ([number, number, string] | null)[]
type Section = {
  xy: number[]
  degree: number[]
  targets: number[]
  costs: number[]
  signals: number[]
  border: number[]
  flags: [number, number[]][]
}
type Read = (file: string, signal: AbortSignal) => Promise<Uint8Array>
export const zeroWalk: Walk = { minutes: 0, meters: 0, points: [] }
const distance = (x: number, y: number) => Math.hypot(x * 0.0083, y * 0.01111)
const unpack = (data: Uint8Array) => JSON.parse(strFromU8(gunzipSync(data)))
class Lru<T> {
  items = new Map<number, T>()
  limit: number
  constructor(limit: number) {
    this.limit = limit
  }
  get(i: number) {
    const val = this.items.get(i)
    if (val !== undefined) {
      this.items.delete(i)
      this.items.set(i, val)
    }
    return val
  }
  set(i: number, v: T) {
    if (this.items.size >= this.limit && !this.items.has(i))
      this.items.delete(this.items.keys().next().value!)
    this.items.set(i, v)
    return v
  }
}
export function section(raw: Section, cell: number) {
  const { degree, costs, border } = raw
  const count = degree.length
  if (
    count > 65536 ||
    raw.xy.length !== 2 * count ||
    raw.targets.length !== costs.length ||
    border.length % 4
  )
    throw Error('Bad section')
  const signals = new Uint8Array(count),
    xy = Int32Array.from(raw.xy)
  for (let k = 2; k < xy.length; k++) xy[k] += xy[k - 2]
  for (const i of raw.signals) signals[i] = 1
  const outside = new Map<number, number>()
  for (let i = 0; i < border.length; i += 4) outside.set(border[i], i + 1)
  const start = new Uint32Array(count + 1),
    targets = new Uint32Array(costs.length),
    penalty = Uint8Array.from(costs)
  for (let u = 0; u < count; u++) {
    start[u + 1] = start[u] + degree[u]
    for (let e = start[u]; e < start[u + 1]; e++) targets[e] = cell * 65536 + u + raw.targets[e]
  }
  if (start[count] !== targets.length) throw Error('Incomplete street section')
  return { xy, signals, outside, border, start, targets, penalty, flags: new Map(raw.flags) }
}
type Block = ReturnType<typeof section>

// Global node IDs preserve every directed seam crossing. Search state belongs
// to one leg. Route coordinates are copied before releasing its working set.
export function walkEngine(index: WalkIndex, read: Read) {
  const regional = index.regional ? regionalRouter(index.regional, read) : undefined
  const core = new Map(index.ids.map((id, i) => [id, i]))
  // Retain compressed sections separately. A long trip can revisit its
  // first neighborhoods for station access after the decoded LRU has moved on.
  const compressed = new Lru<Uint8Array>(24)
  const blocks = new Lru<Block>(8),
    groups = new Lru<string[]>(4),
    rows = new Lru<Row>(12)
  const stats = () => ({ cells: blocks.items.size, groups: groups.items.size, rows: rows.items.size })
  async function downtown(i: number, j: number, signal: AbortSignal) {
    let row = rows.get(i)
    if (!row) {
      const id = Math.floor(i / index.groupSize)
      const group = groups.get(id) ?? groups.set(id, unpack(await read(index.rows[id], signal)))
      const packed = group[i % index.groupSize]
      row = rows.set(i, unpack(Uint8Array.from(atob(packed), (c) => c.charCodeAt(0))))
    }
    const item = row[j]
    if (item) return { minutes: Math.ceil(item[0] / 60), meters: item[1], points: decode(item[2]) }
  }
  async function street(start: number, end: number, signal: AbortSignal): Promise<Walk | undefined> {
    if (start === end) return zeroWalk
    // The offline index takes the union over every possible first exit
    // and last entry, preserving paths that leave and return to one cell.
    const destination = end >>> 16
    const allowed = new Set(index.corridors[start >>> 16][destination])
    const open = new Map<number, Block>()
    const pending = new Map<number, Promise<Block | undefined>>()
    async function obtain(id: number) {
      const cell = id >>> 16
      const cached = blocks.get(cell)
      if (cached) {
        open.set(cell, cached)
        return cached
      }
      const raw = compressed.get(cell) ?? (await read(index.cells[cell], signal))
      signal.throwIfAborted()
      const b = blocks.set(cell, section(unpack(raw), cell))
      compressed.set(cell, raw)
      open.set(cell, b)
      return b
    }
    const [a, b] =
      start >>> 16 === end >>> 16
        ? [await obtain(start), open.get(start >>> 16)!]
        : await Promise.all([obtain(start), obtain(end)])
    const dx = b.xy[2 * (end & 65535)],
      dy = b.xy[2 * (end & 65535) + 1]
    const best = new Map<number, number>([[start, 0]])
    const prev = new Map<number, number>()
    const heap: number[] = [0],
      scores: number[] = [0]
    let size = 0
    function push(id: number, score: number) {
      let k = ++size
      while (k > 1 && scores[k >> 1] > score) {
        heap[k] = heap[k >> 1]
        scores[k] = scores[k >> 1]
        k >>= 1
      }
      heap[k] = id
      scores[k] = score
    }
    function pop() {
      const top = heap[1],
        last = heap[size],
        score = scores[size--]
      let k = 1
      while (2 * k <= size) {
        let child = 2 * k
        if (child < size && scores[child + 1] < scores[child]) child++
        if (scores[child] >= score) break
        heap[k] = heap[child]
        scores[k] = scores[child]
        k = child
      }
      heap[k] = last
      scores[k] = score
      return top
    }
    const span = distance(a.xy[2 * (start & 65535)] - dx, a.xy[2 * (start & 65535) + 1] - dy)
    // A demand read takes priority. Two other sections on a possible
    // shortest path can travel in parallel. Failure is relevant only when
    // that section wins the search queue. Short walks stay demand-only.
    async function crossing(id: number) {
      const cell = id >>> 16
      const requested = pending.get(cell)
      pending.delete(cell)
      const needed = requested ?? obtain(id)
      if (span >= 3000 && !signal.aborted) {
        for (const other of allowed) {
          if (pending.size >= 2) break
          if (other === cell || open.has(other) || pending.has(other) || compressed.items.has(other))
            continue
          pending.set(
            other,
            obtain(other * 65536).then(
              (block) => {
                pending.delete(other)
                return block
              },
              () => undefined,
            ),
          )
        }
      }
      const block = await needed
      signal.throwIfAborted()
      if (!block) throw Error('Street section unavailable')
      return block
    }
    push(start, span)
    while (size) {
      const score = scores[1],
        i = pop(),
        cell = i >>> 16,
        v = i & 65535
      if (i === end) break
      const block = open.get(cell) ?? (await crossing(i))
      const x = block.xy[v * 2],
        y = block.xy[v * 2 + 1],
        base = best.get(i)!
      if (score > base + distance(x - dx, y - dy)) continue
      for (let e = block.start[v]; e < block.start[v + 1]; e++) {
        const j = block.targets[e],
          other = j & 65535
        let u: number, w: number, signalDelay: number
        if (j >>> 16 === cell) {
          u = block.xy[other * 2]
          w = block.xy[other * 2 + 1]
          signalDelay = block.signals[other]
        } else {
          if (!allowed.has(j >>> 16) || !block.flags.get(e)?.includes(destination)) continue
          const k = block.outside.get(j)
          if (k === undefined) throw Error('Missing boundary node')
          u = block.border[k]
          w = block.border[k + 1]
          signalDelay = block.border[k + 2]
        }
        const cost = base + (distance(x - u, y - w) * block.penalty[e]) / 100 + signalDelay * 12
        if (cost >= (best.get(j) ?? Infinity)) continue
        best.set(j, cost)
        prev.set(j, i)
        push(j, cost + distance(u - dx, w - dy))
      }
    }
    if (!prev.has(end)) return
    let meters = 0,
      seconds = 0
    const points: Point[] = [[dx / 1e7, dy / 1e7]]
    for (let i = end; i !== start; i = prev.get(i)!) {
      const j = prev.get(i)!,
        from = open.get(j >>> 16)!,
        to = open.get(i >>> 16)!,
        v = i & 65535,
        p = j & 65535
      const x = from.xy[p * 2],
        y = from.xy[p * 2 + 1],
        length = distance(x - to.xy[v * 2], y - to.xy[v * 2 + 1])
      let stairs = false
      for (let e = from.start[p]; e < from.start[p + 1]; e++)
        if (from.targets[e] === i) stairs = from.penalty[e] === 165
      seconds += length / (stairs ? 0.8 : 1.32) + to.signals[v] * 9
      meters += length
      points.push([x / 1e7, y / 1e7])
    }
    return { meters: Math.round(meters), minutes: Math.ceil(seconds / 60), points: points.reverse() }
  }
  const positions = new Map(Object.keys(index.anchors).map((key, i) => [key, i]))
  let road: ReturnType<typeof roadRouter> | undefined, rail: ReturnType<typeof railRouter> | undefined
  async function route(
    [from, to, mode = 'walk', date = '', departure = 540, limit, accessible, avoid]: Pair,
    signal: AbortSignal,
  ) {
    signal.throwIfAborted()
    if (from === to) return zeroWalk
    if (mode === 'bus' || mode === 'access' || isPriority(mode))
      return regional?.([from, to, mode, date, departure, limit, accessible, avoid], signal)
    if (regional && (!positions.has(from) || !positions.has(to)))
      return regional([from, to, mode, date, departure], signal)
    if (mode !== 'walk') {
      const a = positions.get(from),
        b = positions.get(to)
      if (a === undefined || b === undefined || !index.modes) return
      if (mode === 'train') {
        if (!rail) rail = railRouter(unpack(await read(index.modes.rail, signal)), street)
        return rail(a, b, index.anchors[from], index.anchors[to], date, departure, signal)
      }
      if (!road) road = roadRouter(expandRoads(unpack(await read(index.modes.roads, signal))))
      return road(a, b, mode)
    }
    const i = core.get(from),
      j = core.get(to)
    if (i !== undefined && j !== undefined) return downtown(i, j, signal)
    const a = index.anchors[from],
      b = index.anchors[to]
    if (a === undefined || b === undefined) return
    return street(a, b, signal)
  }
  return { route, stats }
}
