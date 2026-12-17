import type { Point } from './geo.ts'
import type { Walk } from './walkEngine.ts'
import { lineToken, stationToken, type Avoid } from '../shared/alerts.ts'
type Access = [station: number, seconds: number]
type Segment = [shape: number, depart: number, arrive: number]
type Service = [service: string, segments: Segment[], departures: number[]]
type Shape = [from: number, to: number, line: string, coords: number[]]
export type Rail = {
  transfers: Access[][]
  stations: [string, number, number][]
  nodes: number[]
  access: Access[][][]
  shapes: Shape[]
  departures: Service[]
  dates: Record<string, string[]>
}
type Ride = {
  start: number
  end: number
  depart: number
  arrive: number
  line: string
  parts: number[]
}
const weekday = (date: string) => new Date(date + 'T12:00Z').getUTCDay()
export const distance = (a: Point, b: Point) => Math.hypot((a[0] - b[0]) * 83000, (a[1] - b[1]) * 111100)
export const clock = (seconds: number) => {
  const t = Math.floor(seconds / 60),
    h = Math.floor(t / 60) % 24
  return (
    (h % 12 || 12) +
    ':' +
    String(t % 60).padStart(2, '0') +
    (h < 12 ? ' AM' : ' PM') +
    (seconds >= 86400 ? ' next day' : '')
  )
}
const mins = (seconds: number) => Math.ceil(seconds / 60)

export function serviceDays(table: Record<string, string[]>, date: string) {
  const dates = Object.keys(table).sort()
  const sample = !Object.hasOwn(table, date)
  const dow = date ? weekday(date) : 3
  const day = sample
    ? (dates.filter((d) => weekday(d) === dow).at(-3) ?? dates.find((d) => weekday(d) === dow))
    : date
  if (!day) return
  const previous = new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10)
  const calendar = [new Set(table[day]), new Set(table[previous] ?? [])]
  const service = sample
    ? 'Sample ' +
      ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dow] +
      ' schedule'
    : 'Scheduled · ' +
      new Date(day + 'T12:00Z').toLocaleDateString('en-US', {
        timeZone: 'UTC',
        month: 'short',
        day: 'numeric',
      })
  return { calendar, service }
}

export type Entrance = [lon: number, lat: number, ctaName: string, id: number]
export type StationAccess = (Entrance[] | null)[]
export type Platform = { id: number; side: 'start' | 'end'; entry?: Entrance }

export function railRouter(
  data: Rail,
  street: (u: number, v: number, signal: AbortSignal) => Promise<Walk | undefined>,
  accessible?: { entries: StationAccess; pin: (point: Point) => number },
) {
  const at = data.stations.map(() => [] as { run: Service; offset: number }[])
  for (const run of data.departures)
    run[1].forEach(([id], offset) => at[data.shapes[id][0]].push({ run, offset }))
  const station = (n: number): Point => [data.stations[n][1], data.stations[n][2]]
  const name = (n: number) => data.stations[n][0].split(' (')[0]
  function describe(id: number, e?: Entrance) {
    if (!accessible) return
    if (!e) return name(id) + ' · CTA accessible station, entrance unknown'
    if (e[2]) return e[2] + ' · CTA entrance #' + e[3]
    const p = station(id)
    const angle = Math.atan2((e[0] - p[0]) * 83000, (e[1] - p[1]) * 111100)
    const direction = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][
      (Math.round((angle * 4) / Math.PI) + 8) % 8
    ]
    const meters = Math.round(distance(p, [e[0], e[1]]))
    return (
      name(id) +
      ' · ' +
      (meters < 10 ? 'near station pin' : meters + ' m ' + direction + ' of station pin') +
      ' · OpenStreetMap wheelchair tag, verify entrance'
    )
  }
  return async function route(
    a: number,
    b: number,
    from: number,
    to: number,
    date: string,
    departure: number,
    signal: AbortSignal,
    platform?: Platform,
    avoid?: Avoid,
  ): Promise<Walk | undefined> {
    const starts = platform?.side === 'start' ? [[platform.id, 0] as Access] : data.access[0][a]
    const ends = platform?.side === 'end' ? [[platform.id, 0] as Access] : data.access[1][b]
    if (!starts?.length || !ends?.length || departure < 0 || departure >= 1440) return
    // Undated plans use an ordinary midweek schedule. Outside the feed,
    // use a matching sample weekday and explicitly label it in the result.
    const days = serviceDays(data.dates, date)
    if (!days) return
    const { calendar, service } = days
    const origin = departure * 60
    const access = new Map(starts),
      exit = new Map(ends)
    const selected = new Map<number, Entrance>()
    const entrance = (id: number) => selected.get(id) ?? accessible?.entries[id]?.[0]
    const node = (id: number, e = entrance(id)) => (e ? accessible!.pin([e[0], e[1]]) : data.nodes[id])
    if (platform?.entry) selected.set(platform.id, platform.entry)
    const forbidden = avoid?.some((token) => token.startsWith('station:'))
      ? new Set(data.stations.flatMap(([s], i) => (avoid.includes(stationToken(s)) ? [i] : [])))
      : undefined
    const allowed = (id: number) => (!accessible || !!accessible.entries[id]) && !forbidden?.has(id)
    const skip = avoid?.some((token) => token.startsWith('line:'))
      ? data.shapes.map(([, , line]) => avoid.includes(lineToken(line)))
      : undefined
    for (const table of [access, exit]) for (const id of table.keys()) if (!allowed(id)) table.delete(id)
    const connectors = new Map<number, Walk>()
    function rides(start: number, ready: number) {
      const found: Ride[] = []
      for (const {
        run: [service, path, times],
        offset,
      } of at[start]) {
        if (skip?.[path[offset][0]]) continue
        for (const shift of [0, 1]) {
          if (!calendar[shift].has(service)) continue
          const delta = path[offset][1] - shift * 86400
          let low = 0,
            high = times.length
          while (low < high) {
            const m = (low + high) >> 1
            if (times[m] + delta < ready) low = m + 1
            else high = m
          }
          const depart = times[low] + delta
          if (low === times.length || depart > ready + 40 * 60) continue
          const parts: number[] = []
          for (let i = offset; i < path.length; i++) {
            const [id, , arrival] = path[i],
              [, end, line] = data.shapes[id]
            if (skip?.[id]) break
            parts.push(id)
            if (!allowed(end)) continue
            found.push({
              start,
              end,
              line,
              depart,
              arrive: times[low] + arrival - shift * 86400,
              parts: parts.slice(),
            })
          }
        }
      }
      return found
    }
    const transfers = data.transfers.map((row) => new Map(row))
    const cross = new Map<string, Walk>()
    function choose() {
      let best: Ride[] | undefined,
        score = Infinity
      // Retain the earliest arrival per line. The fastest incoming train
      // can itself be on the line required for the second leg.
      const changes = new Map<string, Ride>()
      function consider(ride: Ride, first?: Ride) {
        const tail = exit.get(ride.end)
        if (tail === undefined || ride.end === (first ?? ride).start) return
        const value =
          ride.arrive + tail + (first ? 120 : 0) + (first && first.end !== ride.start ? 90 : 0)
        if (value < score) {
          score = value
          best = first ? [first, ride] : [ride]
        }
      }
      for (const [start, walk] of access) {
        for (const ride of rides(start, origin + walk + (accessible ? 300 : 120))) {
          consider(ride)
          const key = ride.end + '|' + ride.line
          if (ride.arrive < (changes.get(key)?.arrive ?? Infinity)) changes.set(key, ride)
        }
      }
      for (const first of changes.values()) {
        const hub = first.end
        if (first.arrive + 240 >= score) continue
        for (const next of rides(hub, first.arrive + 240))
          if (first.line !== next.line) consider(next, first)
        for (const [near, seconds] of transfers[hub]) {
          if (!allowed(near)) continue
          if (first.arrive + seconds + 180 >= score) continue
          for (const next of rides(near, first.arrive + seconds + 180))
            if (first.line !== next.line) consider(next, first)
        }
      }
      return best
    }
    // The station index gives lower bounds. Check the actual walk and
    // re-run the timetable if a longer approach would miss the departure.
    let chosen: Ride[] | undefined
    for (let i = 0; i < 30; i++) {
      signal.throwIfAborted()
      chosen = choose()
      if (!chosen) return
      const start = chosen[0].start,
        end = chosen.at(-1)!.end
      let changed = false
      for (const [id, inward] of [
        [start, true],
        [end, false],
      ] as const) {
        const key = inward ? id : ~id
        if (connectors.has(key)) continue
        const fixed = platform?.side === (inward ? 'start' : 'end')
        let walk: Walk | undefined
        if (fixed) {
          const e = platform?.entry
          walk = { minutes: 0, meters: 0, points: [e ? [e[0], e[1]] : station(id)] }
        } else {
          const entries = accessible?.entries[id]
          // Check each mapped approach. Prefer CTA evidence on close calls.
          let best = Infinity
          for (const e of entries?.length ? entries : [undefined]) {
            const endpoint = node(id, e)
            const leg = await (inward ? street(from, endpoint, signal) : street(endpoint, to, signal))
            if (!leg || (accessible && leg.steps)) continue
            const gap = e ? distance([e[0], e[1]], station(id)) : 0
            const seconds = leg.minutes * 60 + Math.ceil(gap / 1.32)
            const score = seconds + (e && !e[2] ? 60 : 0)
            if (seconds <= 1140 && score < best) {
              walk = leg
              best = score
              if (e) selected.set(id, e)
            }
          }
        }
        const table = inward ? access : exit
        if (!walk) {
          table.delete(id)
          changed = true
          continue
        }
        const p = inward ? walk.points.at(-1) : walk.points[0]
        const gap = p ? distance(p, station(id)) : 0
        const seconds = walk.minutes * 60 + Math.ceil(gap / 1.32)
        if (seconds > 1140) {
          table.delete(id)
          changed = true
          continue
        }
        connectors.set(key, walk)
        if (seconds !== table.get(id)) {
          table.set(id, seconds)
          changed = true
        }
      }
      if (chosen.length === 2 && chosen[0].end !== chosen[1].start) {
        const u = chosen[0].end,
          v = chosen[1].start,
          k = u + '_' + v
        if (!cross.has(k)) {
          const leg = await street(node(u), node(v), signal)
          if (!leg || leg.points.length < 2 || (accessible && leg.steps)) {
            transfers[u].delete(v)
            changed = true
          } else {
            const seconds =
              leg.minutes * 60 +
              Math.ceil(
                (distance(leg.points[0], station(u)) + distance(leg.points.at(-1)!, station(v))) / 1.32,
              )
            if (seconds > 510) {
              transfers[u].delete(v)
              changed = true
            } else {
              cross.set(k, leg)
              changed ||= seconds !== transfers[u].get(v)
              transfers[u].set(v, seconds)
            }
          }
        }
      }
      if (!changed) break
      chosen = undefined
    }
    if (!chosen) return
    const first = chosen[0],
      last = chosen.at(-1)!
    const approach = access.get(first.start)!,
      egress = exit.get(last.end)!
    const points = connectors.get(first.start)!.points.slice()
    const waypoints: NonNullable<Walk['waypoints']> = []
    function mark(id: number) {
      if (entrance(id)) waypoints.push({ label: describe(id, entrance(id))!, index: points.length })
    }
    if (entrance(first.start))
      waypoints.push({ label: describe(first.start, entrance(first.start))!, index: points.length - 1 })
    const transfer =
      first !== last && first.end !== last.start ? cross.get(first.end + '_' + last.start) : undefined
    const transferMins = transfer ? mins(transfers[first.end].get(last.start)!) : 0
    const paths: [number, number][] = []
    for (const ride of chosen) {
      if (ride !== first && (!transfer || !entrance(first.end))) {
        waypoints.push({
          label: 'Change trains · ' + name(first.end) + ' to ' + ride.line + ' Line',
          index: points.length - 1,
        })
      }
      if (ride === last && transfer) {
        mark(first.end)
        points.push(...transfer.points)
        if (entrance(last.start))
          waypoints.push({
            label: describe(last.start, entrance(last.start))!,
            index: points.length - 1,
          })
      }
      const begin = points.length
      for (const id of ride.parts) {
        const coords = data.shapes[id][3]
        for (let j = 0; j < coords.length; j += 2) {
          const point: Point = [coords[j] / 1e7, coords[j + 1] / 1e7]
          if (!points.length || distance(points.at(-1)!, point) > 0.05) points.push(point)
        }
      }
      // Adjacent rides can share one vertex at the same station.
      const initial = data.shapes[ride.parts[0]][3]
      const joined =
        begin > 0 && distance(points[begin - 1], [initial[0] / 1e7, initial[1] / 1e7]) <= 0.05
      paths.push([joined ? begin - 1 : begin, points.length - 1])
    }
    mark(last.end)
    points.push(...connectors.get(~last.end)!.points)
    let meters = 0
    for (let i = 1; i < points.length; i++) meters += distance(points[i - 1], points[i])
    const itinerary = chosen
      .map(
        (r, i) =>
          (i
            ? transfer
              ? transferMins + ' min walk to ' + name(r.start) + ' · '
              : 'Change at ' + name(r.start) + ' · '
            : '') +
          r.line +
          ' Line at ' +
          clock(r.depart) +
          ' from ' +
          name(r.start) +
          ' to ' +
          name(r.end),
      )
      .join(' · ')
    const wait = first.depart - origin - approach
    const steps = chosen.map((r, i) => ({
      path: paths[i],
      vehicle: 'train' as const,
      boardAt: r.depart,
      alightAt: r.arrive,
      through: !!i && first.end === r.start,
      entry: i && first.end === r.start ? undefined : describe(r.start, entrance(r.start)),
      exit: r !== last && last.start === r.end ? undefined : describe(r.end, entrance(r.end)),
      board: clock(r.depart),
      alight: clock(r.arrive),
      stops: r.parts.length,
      transferMinutes: i ? Math.floor((r.depart - first.arrive) / 60) : undefined,
      line: r.line,
      from: name(r.start),
      to: name(r.end),
      approach: i
        ? transfer
          ? transferMins + ' min walk to ' + name(r.start)
          : 'Change at ' + name(r.start)
        : mins(approach) + ' min walk · about ' + Math.max(1, Math.round(wait / 60)) + ' min to board',
    }))
    const detail =
      mins(approach) +
      ' min walk · ' +
      mins(wait) +
      ' min to board · ' +
      itinerary +
      ' · ' +
      mins(egress) +
      ' min walk'
    return {
      mode: accessible ? 'access' : 'train',
      ...(accessible && { accessible: true }),
      ...(connectors.get(first.start)?.steps || connectors.get(~last.end)?.steps || transfer?.steps
        ? { steps: true }
        : {}),
      ...(waypoints.length && { waypoints }),
      rides: steps,
      exitMinutes: mins(egress),
      approachMinutes: mins(approach),
      minutes: mins(last.arrive + egress - origin),
      meters: Math.round(meters),
      points,
      walkMinutes: mins(approach) + mins(egress) + transferMins,
      detail,
      service,
    }
  }
}
