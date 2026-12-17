import { gunzipSync, strFromU8 } from 'fflate'
import type { Point } from './geo.ts'
import type { Walk } from './walkEngine.ts'
import { clock, distance, serviceDays } from './railRouting.ts'

export type BusIndex = {
  stops: [number, string, number, number, number[]][]
  lines: [string, string, string][]
  dates: Record<string, string[]>
}
type Run = [service: string, times: number[], departures: number[]]
type Pattern = [direction: string, path: number, stops: number[], vertices: number[], runs: Run[]]
type Route = { paths: number[][]; patterns: Pattern[] }
type Ride = {
  line: number
  pattern: Pattern
  start: number
  end: number
  from: number
  to: number
  depart: number
  arrive: number
}
type Journey = { first: Ride; last: Ride; change: number }
const stopId = (n: number) => (n < 0 ? ~n : n)
const minutes = (s: number) => Math.ceil(s / 60)
const unpack = (bytes: Uint8Array) => JSON.parse(strFromU8(gunzipSync(bytes)))
const maxWalk = 900

export function busRouter(
  file: string,
  read: (file: string, signal: AbortSignal) => Promise<Uint8Array>,
  pin: (p: Point) => number,
  street: (u: number, v: number, signal: AbortSignal) => Promise<Walk | undefined>,
) {
  let data: BusIndex | undefined
  const index = async (signal: AbortSignal) => (data ??= unpack(await read(file, signal)) as BusIndex)
  const cache = new Map<number, Route>()
  async function route(
    u: number,
    v: number,
    a: Point,
    b: Point,
    date: string,
    departure: number,
    signal: AbortSignal,
    widen = false,
    options?: { line?: number; hub?: 'first' | 'last'; street?: typeof street; exclude?: Set<number> },
  ): Promise<Walk | undefined> {
    if (departure < 0 || departure >= 1440) return
    signal.throwIfAborted()
    const { lines, dates, stops } = await index(signal)
    const walkStreet = options?.street ?? street
    const day = serviceDays(dates, date)
    if (!day) return
    const { calendar, service } = day
    const origin = departure * 60
    const point = (i: number): Point => [stops[i][2], stops[i][3]]
    const label = (i: number) => stops[i][1] + ' (#' + stops[i][0] + ')'
    const lineName = (r: Ride) => '#' + lines[r.line][0] + ' ' + lines[r.line][1] + ' · ' + r.pattern[0]
    function nearby(p: Point, hub: boolean) {
      const walks = new Map<number, number>(),
        routes = new Map<number, number>()
      for (let i = 0; i < stops.length; i++) {
        if (Math.abs(stops[i][3] - p[1]) > 0.0064) continue
        const d = distance(p, point(i))
        if (d > (hub ? 320 : 700)) continue
        walks.set(i, Math.floor(d / 1.32))
        for (const line of stops[i][4])
          if (!options?.exclude?.has(line)) routes.set(line, Math.min(routes.get(line) ?? Infinity, d))
      }
      return { walks, routes }
    }
    const { walks: access, routes: start } = nearby(a, options?.hub === 'first'),
      { walks: exit, routes: end } = nearby(b, options?.hub === 'last')
    if (!start.size || !end.size) return
    // Prefer through lines. Bound schedule transfers, memory and requests even in the Loop.
    const direct = [...start.keys()]
      .filter((i) => end.has(i))
      .filter((i) => options?.line === undefined || i === options.line)
      .sort((x, y) => start.get(x)! + end.get(x)! - start.get(y)! - end.get(y)!)
    const nearest = (routes: Map<number, number>) =>
      [...routes.keys()].sort((x, y) => routes.get(x)! - routes.get(y)!)
    if (options?.line !== undefined && !direct.length) return
    const selected = new Set(direct.slice(0, 2))
    const throughOnly = selected.size > 0 && !widen
    const origins = nearest(start),
      destinations = nearest(end)
    for (
      let i = 0;
      !throughOnly && i < Math.max(origins.length, destinations.length) && selected.size < 4;
      i++
    ) {
      for (const line of [origins[i], destinations[i]])
        if (line !== undefined && selected.size < 4) selected.add(line)
    }
    // Sequential reads keep cancellation cheap and avoid any parallel decompressions.
    for (const line of selected) {
      signal.throwIfAborted()
      const path = cache.get(line) ?? (unpack(await read(lines[line][2], signal)) as Route)
      cache.delete(line)
      cache.set(line, path)
      if (cache.size > 4) cache.delete(cache.keys().next().value!)
    }
    // A route may have several destination variants and different travel times
    // across the day. Search each active timing pattern independently.
    const patterns: {
      line: number
      pattern: Pattern
      active: [number[], number[], number][]
      targets: number[]
    }[] = []
    for (const line of selected) {
      for (const pattern of cache.get(line)!.patterns) {
        const active: [number[], number[], number][] = []
        for (const [id, times, runs] of pattern[4]) {
          for (const shift of [0, 1])
            if (calendar[shift].has(id)) active.push([times, runs, shift * 86400])
        }
        const targets: number[] = []
        pattern[2].forEach((raw, i) => {
          if (exit.has(stopId(raw))) targets.push(i)
        })
        if (active.length) patterns.push({ line, pattern, active, targets })
      }
    }
    const connectors = new Map<string, Walk | null>()
    const crossKey = (i: number, j: number) => i + '_' + j
    function choose(): Journey | undefined {
      let best: Journey | undefined,
        score = Infinity
      const reach = new Map<number, Map<number, Ride>>()
      function board(p: (typeof patterns)[number], i: number, ready: number, first?: Ride, change = 0) {
        const { line, pattern, active, targets } = p
        const ids = pattern[2],
          from = ids[i]
        if (from < 0 || ready >= score) return
        for (const [times, runs, shift] of active) {
          const delta = times[i] - shift
          let lo = 0,
            hi = runs.length
          while (lo < hi) {
            const mid = (lo + hi) >> 1
            if (runs[mid] + delta < ready) lo = mid + 1
            else hi = mid
          }
          if (lo === runs.length) continue
          const depart = runs[lo] + delta
          if (depart > ready + 2400 || depart >= score) continue
          for (let k = first ? 0 : i + 1; k < (first ? targets.length : ids.length); k++) {
            const j = first ? targets[k] : k
            if (j <= i || times[j] <= times[i]) continue
            const arrive = runs[lo] + times[j] - shift
            if (arrive >= score) break
            const to = stopId(ids[j])
            if (to === from || to === first?.from) continue
            const tail = exit.get(to)
            if (tail !== undefined) {
              const value =
                arrive +
                tail +
                (first ? 240 : 0) +
                0.25 * (access.get(first?.from ?? from)! + tail + change)
              if (value < score) {
                const last = { line, pattern, start: i, end: j, from, to, depart, arrive }
                score = value
                best = { first: first ?? last, last, change }
              }
            }
            if (first || throughOnly) continue
            let byLine = reach.get(to)
            if (!byLine) {
              byLine = new Map()
              reach.set(to, byLine)
            }
            if (arrive < (byLine.get(line)?.arrive ?? Infinity))
              byLine.set(line, { line, pattern, start: i, end: j, from, to, depart, arrive })
          }
        }
      }
      for (const p of patterns) {
        if (!start.has(p.line)) continue
        p.pattern[2].forEach((id, i) => {
          const walk = access.get(id)
          if (walk !== undefined) board(p, i, origin + walk + 90)
        })
      }
      // Search one change at the same stop or a nearby intersection.
      for (const p of patterns) {
        if (!p.targets.length) continue
        const ids = p.pattern[2]
        for (let i = 0; i < p.targets.at(-1)!; i++) {
          const id = ids[i]
          if (id < 0) continue
          for (const [hub, rides] of reach) {
            if (Math.abs(stops[hub][3] - stops[id][3]) > 0.0017) continue
            const d = distance(point(hub), point(id))
            if (d > 180) continue
            const walk = connectors.get(crossKey(hub, id))
            if (walk === null) continue
            const change = walk ? walk.minutes * 60 : Math.ceil(d / 1.32)
            for (const first of rides.values()) {
              if (first.line !== p.line) board(p, i, first.arrive + change + 150, first, change)
            }
          }
        }
      }
      return best
    }
    // Street times replace straight-line lower bounds before a ride is shown.
    // Re-query after any change, including a missed connection or an unsnappable pin.
    for (let attempt = 0; attempt < 16; attempt++) {
      signal.throwIfAborted()
      const journey = choose()
      if (!journey) break
      const { first, last, change } = journey
      const entry = 'a' + first.from,
        leave = 'b' + last.to,
        key = crossKey(first.to, last.from)
      let changed = false
      for (const [id, table, enter, k] of [
        [first.from, access, true, entry],
        [last.to, exit, false, leave],
      ] as const) {
        if (connectors.has(k)) continue
        const node = pin(point(id))
        const leg = await (enter ? walkStreet(u, node, signal) : walkStreet(node, v, signal))
        if (!leg || leg.minutes * 60 > maxWalk) {
          table.delete(id)
          changed = true
          continue
        }
        connectors.set(k, leg)
        if (table.get(id) !== leg.minutes * 60) {
          table.set(id, leg.minutes * 60)
          changed = true
        }
      }
      if (first !== last && first.to !== last.from && !connectors.has(key)) {
        const leg = await walkStreet(pin(point(first.to)), pin(point(last.from)), signal)
        connectors.set(key, leg && leg.minutes <= 6 ? leg : null)
        changed = true
      }
      if (changed) continue
      const approach = connectors.get(entry)!,
        egress = connectors.get(leave)!
      const points = approach.points.slice()
      const waypoints: NonNullable<Walk['waypoints']> = []
      const rides = (first === last ? [first] : [first, last]).map((r, i) => {
        if (i) points.push(...(connectors.get(key)?.points ?? []))
        const path = cache.get(r.line)!.paths[r.pattern[1]],
          vertices = r.pattern[3]
        const start = points.length
        waypoints.push({ label: 'Board ' + lineName(r) + ' · ' + label(r.from), index: start })
        points.push(point(r.from))
        for (let j = vertices[r.start] * 2; j < vertices[r.end] * 2; j += 2)
          points.push([path[j] / 1e6, path[j + 1] / 1e6])
        waypoints.push({ label: 'Get off · ' + label(r.to), index: points.length })
        points.push(point(r.to))
        return {
          path: [start, points.length - 1] as [number, number],
          line: lineName(r),
          vehicle: 'bus' as const,
          boardAt: r.depart,
          alightAt: r.arrive,
          from: label(r.from),
          to: label(r.to),
          board: clock(r.depart),
          alight: clock(r.arrive),
          stops: r.end - r.start,
          transferMinutes: i ? Math.floor((r.depart - first.arrive) / 60) : undefined,
          approach: i
            ? change
              ? minutes(change) + ' min walk'
              : 'Same stop'
            : approach.minutes +
              ' min walk · ' +
              minutes(r.depart - origin - approach.minutes * 60) +
              ' min to board',
        }
      })
      points.push(...egress.points)
      let meters = 0
      for (let i = 1; i < points.length; i++) meters += distance(points[i - 1], points[i])
      return {
        mode: 'bus',
        minutes: minutes(last.arrive - origin) + egress.minutes,
        meters: Math.round(meters),
        points,
        service,
        rides,
        waypoints,
        steps: !!(approach.steps || egress.steps || connectors.get(key)?.steps),
        detail: rides
          .map((r) => r.line + ' at ' + r.board + ' from ' + r.from + ' to ' + r.to)
          .join(' · '),
        walkMinutes: approach.minutes + egress.minutes + minutes(change),
        exitMinutes: egress.minutes,
        approachMinutes: approach.minutes,
      }
    }
    if (throughOnly && options?.line === undefined)
      return route(u, v, a, b, date, departure, signal, true, options)
  }
  return Object.assign(route, { index })
}
