import type { Point } from './geo.ts'
import { railRouter } from './railRouting.ts'
import type { Mode, Walk, Pair } from './walkEngine.ts'
import { gunzipSync, strFromU8 } from 'fflate'

export type RegionalIndex = {
  walk: string
  road: string
  rail: string
  access: string
  near: Record<string, string>
  ids: string[]
}
type Read = (file: string, signal: AbortSignal) => Promise<Uint8Array>

// Decode directly into the worker's typed columns. No JS objects per edge.
// Each incoming road edge is a different search state for turn restrictions.
export function network(buffer: Uint8Array, road: boolean) {
  const data = buffer.buffer as ArrayBuffer
  const [n, m, count, rules] = new Uint32Array(data, 0, 4)
  let offset = 16
  function words(k: number) {
    const a = new Int32Array(data, offset, k)
    offset += k * 4
    return a
  }
  const xy = words(2 * n),
    dest = words(m),
    anchors = words(count)
  const bikes = road ? words(count) : anchors
  const ways = words(road ? m : 0),
    restrictions = words(rules * 6)
  const barred = new Map<number, Int32Array[]>()
  for (let j = 0; j < rules * 6; j += 6) {
    const u = restrictions[j]
    if (!barred.has(u)) barred.set(u, [])
    barred.get(u)!.push(restrictions.subarray(j + 1, j + 6))
  }
  if (offset + n + m * (road ? 3 : 1) !== buffer.length) throw Error('Incomplete city graph')
  const flags = buffer.subarray(offset, offset + n),
    profile = buffer.subarray(offset + n)
  const start = new Uint32Array(n + 1)
  const src = new Uint32Array(road ? m : 0)
  for (let i = 2; i < xy.length; i++) xy[i] += xy[i - 2]
  for (let i = 0; i < n; i++) {
    start[i + 1] = start[i] + (flags[i] & 127)
    for (let e = start[i]; e < start[i + 1]; e++) {
      dest[e] += i
      if (road) {
        src[e] = i
        if (e) ways[e] += ways[e - 1]
      }
    }
  }
  if (start[n] !== m) throw Error('Invalid city graph')
  const point = (i: number): Point => [xy[i * 2] / 1e7, xy[i * 2 + 1] / 1e7]
  const distance = (a: number, b: number) =>
    Math.sqrt(((xy[a * 2] - xy[b * 2]) * 0.0083) ** 2 + ((xy[a * 2 + 1] - xy[b * 2 + 1]) * 0.01111) ** 2)
  const best = new Float64Array(road ? m : n),
    previous = new Int32Array(best.length)
  const cost: number[] = [],
    priority: number[] = [],
    ids: number[] = []
  let size = 0
  function copy(i: number, j: number) {
    priority[i] = priority[j]
    cost[i] = cost[j]
    ids[i] = ids[j]
  }
  function push(id: number, c: number, p: number) {
    let i = ++size
    while (i > 1 && priority[i >> 1] > p) {
      copy(i, i >> 1)
      i >>= 1
    }
    ids[i] = id
    cost[i] = c
    priority[i] = p
  }
  function pop() {
    let i = 1
    while (i * 2 < size) {
      let child = i * 2
      if (child + 1 < size && priority[child + 1] < priority[child]) child++
      if (priority[child] >= priority[size]) break
      copy(i, child)
      i = child
    }
    copy(i, size--)
  }
  function search(first: number, last: number, mode: Mode, limit = Infinity): Walk | undefined {
    if (first < 0 || last < 0 || first >= n || last >= n) return
    if (first === last) return { minutes: 0, meters: 0, points: [point(first)] }
    const bike = mode === 'bike',
      rate = bike ? m : 0
    const h = road ? 3.6 / (bike ? 20 : 44) : 1
    size = 0
    best.fill(Infinity)
    if (!road) best[first] = 0
    push(road ? -1 : first, 0, 0)
    while (size) {
      const id = ids[1],
        base = cost[1]
      pop()
      if (id >= 0 && base !== best[id]) continue
      const u = road ? (id < 0 ? first : dest[id]) : id
      if (base >= limit) continue
      if (u === last) {
        const points = [point(last)]
        let meters = 0,
          seconds = 0
        for (let k = id; k !== (road ? -1 : first);) {
          const e = previous[k],
            v = road ? dest[k] : k,
            a = road ? src[k] : e >>> 1
          const length = distance(v, a)
          meters += length
          seconds += road
            ? (length * 3.6) / profile[k + rate] + (flags[v] >>> 7) * (bike ? 9 : 13)
            : length / (e & 1 ? 0.8 : 1.32) + (flags[v] >>> 7) * 9
          points.push(point(a))
          k = road ? e : a
        }
        points.reverse()
        const moving = Math.max(1, Math.ceil(seconds / 60))
        if (!road) return { meters: Math.round(meters), minutes: moving, points }
        return {
          mode,
          points,
          meters: Math.round(meters),
          minutes: moving + (bike ? 2 : 7),
          detail:
            moving +
            ' min ' +
            (bike ? 'riding + 2 min to unlock and park' : 'driving + 7 min for parking and walking'),
        }
      }
      const rules = road && id >= 0 ? barred.get(u) : undefined
      for (let e = start[u]; e < start[u + 1]; e++) {
        const v = dest[e],
          speed = profile[e + rate]
        if (!speed) continue
        if (road && id >= 0) {
          if (src[id] === v) continue
          if (
            rules?.some(
              ([from, to, m, only, uturn]) =>
                m === (bike ? 2 : 1) &&
                from === ways[id] &&
                !uturn &&
                (only ? to !== ways[e] : to === ways[e]),
            )
          )
            continue
        }
        const d = distance(u, v),
          light = flags[v] >>> 7
        const c =
          base +
          (road
            ? ((d * 3.6) / speed + light * (bike ? 9 : 13)) * (bike ? profile[2 * m + e] / 10 : 1)
            : (d * speed) / 100 + light * 12)
        const next = road ? e : v
        if (c >= best[next]) continue
        best[next] = c
        previous[next] = road ? id : 2 * u + Number(speed === 165)
        push(next, c, c + distance(v, last) * h)
      }
    }
  }
  return { search, anchors, bikes }
}

export function regionalRouter(index: RegionalIndex, read: Read) {
  const pos = new Map(index.ids.map((id, i) => [id, i]))
  let motor: ReturnType<typeof network> | undefined
  let foot: ReturnType<typeof network> | undefined
  type Access = { anchors: number[]; stations: number[]; points: Point[] }
  let access: Access | undefined
  const shards = new Map<string, ReturnType<typeof network>>()
  const positions = new Map<number, number>()
  async function shortWalk(u: number, v: number, signal: AbortSignal) {
    if (u < 0 || v < 0) return
    if (!foot) {
      const i = positions.get(u)!,
        j = positions.get(v)!
      const [x, y] = access!.points[i],
        [a, b] = access!.points[j]
      // Reflect one endpoint across each edge of the local rectangle.
      // The minimum reflected distance bounds every path leaving it.
      const cx = Math.floor((x + a) / 4800 + 0.5),
        cy = Math.floor((y + b) / 4800 + 0.5)
      const file = index.near[cx + '_' + cy]
      const dx = 5400 - Math.abs(x + a - 4800 * cx),
        dy = 5400 - Math.abs(y + b - 4800 * cy)
      if (file && Math.abs(a - x) < dx - 2 && Math.abs(b - y) < dy - 2) {
        let part = shards.get(file)
        if (!part) {
          part = network(gunzipSync(await read(file, signal)), false)
          if (shards.size >= 3) shards.delete(shards.keys().next().value!)
          shards.set(file, part)
        }
        // Allow for rounding of the metre coordinates in the directory.
        const limit = Math.min(Math.hypot(dx, b - y), Math.hypot(dy, a - x)) - 3
        const leg = part.search(part.anchors[i], part.anchors[j], 'walk', limit)
        if (leg) return leg
      }
      foot = network(gunzipSync(await read(index.walk, signal)), false)
      shards.clear()
    }
    return foot.search(u, v, 'walk')
  }
  let rail: ReturnType<typeof railRouter> | undefined
  return async function route(
    [from, to, mode = 'walk', date = '', departure = 540]: Pair,
    signal: AbortSignal,
  ) {
    const a = pos.get(from),
      b = pos.get(to)
    if (a === undefined || b === undefined) return
    if (mode === 'drive' || mode === 'bike') {
      motor ??= network(gunzipSync(await read(index.road, signal)), true)
      const table = mode === 'drive' ? motor.anchors : motor.bikes
      return motor.search(table[a], table[b], mode)
    }
    if (mode === 'train' && !rail) {
      rail = railRouter(JSON.parse(strFromU8(gunzipSync(await read(index.rail, signal)))), shortWalk)
    }
    if (!access) {
      access = JSON.parse(strFromU8(gunzipSync(await read(index.access, signal)))) as Access
      ;[...access.anchors, ...access.stations].forEach((id, i) => positions.set(id, i))
    }
    const u = access.anchors[a],
      v = access.anchors[b]
    if (u < 0 || v < 0) return
    if (mode === 'walk') return shortWalk(u, v, signal)
    return rail!(a, b, u, v, date, departure, signal)
  }
}
