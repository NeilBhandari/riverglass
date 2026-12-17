import type { Point } from './geo.ts'
import { railRouter, distance, type Rail, type StationAccess } from './railRouting.ts'
import { busRouter } from './busRouting.ts'
import { transitRouter } from './ctaRouting.ts'
import { isPriority } from '../shared/profile.ts'
import type { Mode, Walk, Pair } from './walkEngine.ts'
import { gunzipSync, strFromU8 } from 'fflate'

export type RegionalIndex = {
  walk: string
  road: string
  rail: string
  bus?: string
  entries?: string
  access: string
  near: Record<string, string>
  ids: string[]
  pins?: [id: string, point: Point][]
}
type Read = (file: string, signal: AbortSignal) => Promise<Uint8Array>

// Real node numbers index the binary graph. New listings have no such number
// until the relevant neighborhood is loaded. Keep them distinct from -1 (no route).
const pinBase = 0x40000000
const transitBase = 0x60000000
const walkRadius = 75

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
  function search(
    first: number,
    last: number,
    mode: Mode,
    limit = Infinity,
    avoidSteps = false,
  ): Walk | undefined {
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
        let steps = false
        let meters = 0,
          seconds = 0
        for (let k = id; k !== (road ? -1 : first);) {
          const e = previous[k],
            v = road ? dest[k] : k,
            a = road ? src[k] : e >>> 1
          const length = distance(v, a)
          meters += length
          if (!road && e & 1) steps = true
          seconds += road
            ? (length * 3.6) / profile[k + rate] + (flags[v] >>> 7) * (bike ? 9 : 13)
            : length / (e & 1 ? 0.8 : 1.32) + (flags[v] >>> 7) * 9
          points.push(point(a))
          k = road ? e : a
        }
        points.reverse()
        const moving = Math.max(1, Math.ceil(seconds / 60))
        if (!road)
          return { meters: Math.round(meters), minutes: moving, points, ...(steps && { steps }) }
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
        if (!speed || (avoidSteps && !road && speed === 165)) continue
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
  // Only called for added destinations, never at map startup. Cache per
  // graph and mode because local tile indices differ from citywide indices.
  const snaps = new Map<string, number>()
  // An elevator or a door can sit on a tiny isolated platform component.
  // Snap transit pins to a nearby connected sidewalk, within the normal cap.
  function connected(i: number) {
    const seen = new Set([i])
    for (const v of seen) {
      for (let j = start[v]; j < start[v + 1]; j++) {
        if (profile[j] && profile[j] !== 165) seen.add(dest[j])
        if (seen.size >= 20) return true
      }
    }
    return false
  }
  function nearest([lon, lat]: Point, mode: Mode) {
    const key = mode + '|' + lon + '|' + lat
    const known = snaps.get(key)
    if (known !== undefined) return known
    const radius = road ? (mode === 'bike' ? 100 : 140) : walkRadius
    let best = radius * radius,
      chosen = -1
    const rate = mode === 'bike' ? m : 0
    for (let i = 0; i < n; i++) {
      const dx = (xy[2 * i] - lon * 1e7) * 0.0083
      if (Math.abs(dx) > radius) continue
      const dy = (xy[2 * i + 1] - lat * 1e7) * 0.01111
      const squared = dx * dx + dy * dy
      if (squared >= best) continue
      if (!road && mode === 'access' && !connected(i)) continue
      for (let e = start[i]; e < start[i + 1]; e++) {
        if (!profile[rate + e] || (!road && mode === 'access' && profile[e] === 165)) continue
        best = squared
        chosen = i
        break
      }
    }
    snaps.set(key, chosen)
    return chosen
  }
  return { search, anchors, bikes, nearest }
}

export function regionalRouter(index: RegionalIndex, read: Read) {
  const pos = new Map(index.ids.map((id, i) => [id, i]))
  const pins = index.pins ?? []
  const base = index.ids.length
  pins.forEach(([id], i) => pos.set(id, base + i))
  const stops: Point[] = []
  const byPoint = new Map<string, number>()
  function stop(point: Point) {
    const key = point.join(',')
    const known = byPoint.get(key)
    if (known !== undefined) return known
    const id = transitBase + stops.length
    byPoint.set(key, id)
    stops.push(point)
    positions.set(id, access!.points.length)
    access!.points.push([(point[0] + 87.62595) * 83000, (point[1] - 41.88895) * 111100])
    return id
  }
  function endpoint(graph: ReturnType<typeof network>, id: number, local?: number, avoidSteps = false) {
    if (id >= pinBase)
      return graph.nearest(
        id >= transitBase ? stops[id - transitBase] : pins[id - pinBase][1],
        avoidSteps ? 'access' : 'walk',
      )
    return local === undefined ? id : graph.anchors[local]
  }
  let motor: ReturnType<typeof network> | undefined
  let foot: ReturnType<typeof network> | undefined
  type Access = { anchors: number[]; stations: number[]; points: Point[] }
  let access: Access | undefined
  const shards = new Map<string, ReturnType<typeof network>>()
  // Nearby entrances can span more districts than the three decoded graphs.
  // Keep a bounded set of compressed files to avoid re-fetching them.
  const recent = new Map<string, Uint8Array>()
  let retained = 0
  async function district(file: string, signal: AbortSignal) {
    const saved = recent.get(file)
    if (saved) return saved
    const bytes = await read(file, signal)
    signal.throwIfAborted()
    while (recent.size && retained + bytes.byteLength > 2_000_000) {
      const oldest = recent.keys().next().value!
      retained -= recent.get(oldest)!.byteLength
      recent.delete(oldest)
    }
    if (bytes.byteLength <= 2_000_000) {
      retained += bytes.byteLength
      recent.set(file, bytes)
    }
    return bytes
  }
  const positions = new Map<number, number>()
  async function shortWalk(u: number, v: number, signal: AbortSignal, avoidSteps = false) {
    signal.throwIfAborted()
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
      const margin = (Number(u >= pinBase) + Number(v >= pinBase)) * walkRadius
      if (file && Math.abs(a - x) < dx - 2 - 2 * margin && Math.abs(b - y) < dy - 2 - 2 * margin) {
        let part = shards.get(file)
        if (!part) {
          part = network(gunzipSync(await district(file, signal)), false)
          if (shards.size >= 3) shards.delete(shards.keys().next().value!)
          shards.set(file, part)
        }
        // Account for both rounding and possible offsets from new street pins.
        const limit = Math.min(Math.hypot(dx, b - y), Math.hypot(dy, a - x)) - 3 - margin
        const leg = part.search(
          endpoint(part, u, i, avoidSteps),
          endpoint(part, v, j, avoidSteps),
          'walk',
          limit,
          avoidSteps,
        )
        if (leg || u >= transitBase || v >= transitBase) return leg
      }
      foot = network(gunzipSync(await read(index.walk, signal)), false)
      shards.clear()
      recent.clear()
      retained = 0
    }
    return foot.search(
      endpoint(foot, u, undefined, avoidSteps),
      endpoint(foot, v, undefined, avoidSteps),
      'walk',
      Infinity,
      avoidSteps,
    )
  }
  async function transferWalk(u: number, v: number, signal: AbortSignal, avoidSteps = true) {
    const leg = await shortWalk(u, v, signal, avoidSteps)
    if (!leg) return
    let extra = 0
    if (u >= transitBase) {
      const p = stops[u - transitBase]
      extra += distance(p, leg.points[0])
      leg.points.unshift(p)
    }
    if (v >= transitBase) {
      const p = stops[v - transitBase]
      extra += distance(p, leg.points.at(-1)!)
      leg.points.push(p)
    }
    leg.minutes += Math.ceil(extra / 79.2)
    leg.meters += Math.round(extra)
    return leg
  }
  let rail: ReturnType<typeof railRouter> | undefined
  let accessible: ReturnType<typeof railRouter> | undefined
  let bus: ReturnType<typeof busRouter> | undefined
  let stationData: Rail | undefined
  let entries: StationAccess | undefined
  let confirmed: StationAccess | undefined
  let confirmedRail: ReturnType<typeof railRouter> | undefined
  const transit = transitRouter()
  const standardWalk = (x: number, y: number, s: AbortSignal) => transferWalk(x, y, s, false)
  let indexed = pins.length,
    accessCount = 0,
    railCount = 0
  return async function route(
    [from, to, mode = 'walk', date = '', departure = 540, maxWalk, stepFree = false, avoid]: Pair,
    signal: AbortSignal,
  ) {
    signal.throwIfAborted()
    while (indexed < pins.length) {
      pos.set(pins[indexed][0], base + indexed)
      indexed++
    }
    const a = pos.get(from),
      b = pos.get(to)
    const doors = avoid?.includes('doors')
    if (doors) stepFree = true
    if (a === undefined || b === undefined) return
    if (mode === 'drive' || mode === 'bike') {
      motor ??= network(gunzipSync(await read(index.road, signal)), true)
      const table = mode === 'drive' ? motor.anchors : motor.bikes
      const node = (i: number) => (i < base ? table[i] : motor!.nearest(pins[i - base][1], mode))
      return motor.search(node(a), node(b), mode)
    }
    if (mode === 'train' || mode === 'access' || isPriority(mode)) {
      const data = (stationData ??= JSON.parse(
        strFromU8(gunzipSync(await read(index.rail, signal))),
      ) as Rail)
      // Initial lower bounds only. Verify access and exit on real streets.
      while (railCount < indexed) {
        const i = railCount++
        const [x, y] = pins[i][1]
        const nearby: [number, number][] = []
        data.stations.forEach(([, lon, lat], id) => {
          const d = Math.hypot((x - lon) * 83000, (y - lat) * 111100)
          const seconds = Math.floor(Math.max(0, d - walkRadius) / 1.32)
          if (seconds <= 1140) nearby.push([id, seconds])
        })
        for (const table of data.access) table[base + i] = nearby
      }
      if (mode === 'access' || stepFree) {
        if (!index.entries) return
        accessible ??= railRouter(data, transferWalk, {
          entries: (entries ??= JSON.parse(
            strFromU8(gunzipSync(await read(index.entries, signal))),
          ) as StationAccess),
          pin: stop,
        })
        if (doors && !confirmedRail) {
          confirmed = entries!.map((list) => {
            const official = list?.filter((e) => !!e[2])
            return official?.length ? official : null
          })
          confirmedRail = railRouter(data, transferWalk, { entries: confirmed, pin: stop })
        }
      } else rail ??= railRouter(data, shortWalk)
    }
    if (!access) {
      access = JSON.parse(strFromU8(gunzipSync(await read(index.access, signal)))) as Access
      ;[...access.anchors, ...access.stations].forEach((id, i) => positions.set(id, i))
    }
    // Append after the station rows to preserve all packed anchor indices.
    while (accessCount < indexed) {
      const i = accessCount++
      const [lon, lat] = pins[i][1]
      positions.set(pinBase + i, access.points.length)
      access.anchors[base + i] = pinBase + i
      access.points.push([(lon + 87.62595) * 83000, (lat - 41.88895) * 111100])
    }
    const u = access.anchors[a],
      v = access.anchors[b]
    if (u < 0 || v < 0) return
    if (mode === 'walk') return shortWalk(u, v, signal)
    if (mode === 'access') return accessible!(a, b, u, v, date, departure, signal)
    if (mode === 'bus' || isPriority(mode)) {
      if (!index.bus) return
      bus ??= busRouter(index.bus, read, stop, standardWalk)
      const point = (id: number): Point => {
        const [x, y] = access!.points[positions.get(id)!]
        return [x / 83000 - 87.62595, y / 111100 + 41.88895]
      }
      if (isPriority(mode))
        return transit(
          [a, b, date, departure, maxWalk, stepFree].join('|'),
          mode,
          maxWalk,
          signal,
          stationData!,
          doors ? confirmedRail! : stepFree ? accessible! : rail!,
          bus,
          stop,
          stepFree ? transferWalk : standardWalk,
          a,
          b,
          u,
          v,
          point(u),
          point(v),
          date,
          departure,
          doors ? confirmed : stepFree ? entries : undefined,
          avoid,
        )
      return bus(u, v, point(u), point(v), date, departure, signal)
    }
    return rail!(a, b, u, v, date, departure, signal)
  }
}
