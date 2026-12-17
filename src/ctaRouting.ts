import type { Point } from './geo.ts'
import type { Walk } from './walkEngine.ts'
import type { Priority } from '../shared/profile.ts'
import type { busRouter, BusIndex } from './busRouting.ts'
import {
  distance,
  type railRouter,
  type Rail,
  type StationAccess,
  type Entrance,
} from './railRouting.ts'
import { fareQuote, taps } from './ctaFare.ts'
import { blocked, lineToken, stationToken, type Avoid } from '../shared/alerts.ts'

type Hub = { id: number; line: number; entry?: Entrance; point: Point; score: number }
type Choices = Record<Priority, Walk>
const lastRide = (w: Walk) => w.rides!.at(-1)!
function summary(w: Walk) {
  const rides = w.rides!
  return {
    minutes: w.minutes,
    walking: w.walkMinutes!,
    changes: rides.length - 1,
    fare: fareQuote(taps(rides)).regular,
    lines: rides.map((r) => (r.vehicle === 'bus' ? r.line.split(' ')[0] : r.line)).join(' → '),
  }
}

export function rankJourneys(routes: Walk[], maxWalk?: number) {
  const valid = routes
    .filter((w) => w.rides?.length && (maxWalk === undefined || w.walkMinutes! <= maxWalk))
    .map((w) => ({ w, ...summary(w) }))
  if (!valid.length) return
  // Use an explicit tie-break order. Coincident winners share their geometry.
  const pick = (key: 'minutes' | 'walking' | 'changes' | 'fare') =>
    valid
      .slice()
      .sort(
        (a, b) =>
          a[key] - b[key] ||
          a.minutes - b.minutes ||
          a.changes - b.changes ||
          a.walking - b.walking ||
          a.fare - b.fare,
      )[0].w
  return {
    fastest: pick('minutes'),
    cheapest: pick('fare'),
    fewest: pick('changes'),
    least: pick('walking'),
  }
}

function join(first: Walk, last: Walk, offset: number, hub: Hub) {
  const earlier = lastRide(first),
    later = last.rides![0]
  const between = Math.floor((later.boardAt - earlier.alightAt) / 60)
  const walking = first.exitMinutes! + last.approachMinutes!
  if (!Number.isFinite(walking) || walking > 10 || between < walking) return
  const split = first.points.length
  const nextRides = last.rides!.map((r) => ({
    ...r,
    path: [r.path[0] + split, r.path[1] + split] as [number, number],
  }))
  const rides = [
    ...first.rides!,
    {
      ...nextRides[0],
      transferMinutes: between,
      approach: walking ? walking + ' min transfer walk' : 'Change at the station',
    },
    ...nextRides.slice(1),
  ]
  const waypoints = [...(first.waypoints ?? [])]
  if (!hub.entry)
    waypoints.push({
      index: split,
      label: 'Transfer · ' + (later.vehicle === 'train' ? later.from : earlier.to) + ' station',
    })
  for (const mark of last.waypoints ?? []) waypoints.push({ ...mark, index: mark.index + split })
  return {
    points: first.points.concat(last.points),
    minutes: offset + last.minutes,
    meters: first.meters + last.meters,
    rides,
    waypoints,
    steps: !!(first.steps || last.steps),
    walkMinutes: first.walkMinutes! + last.walkMinutes!,
    exitMinutes: last.exitMinutes,
    service: first.service,
    detail: first.detail + ' → ' + last.detail,
  } satisfies Walk
}

// Find bus lines serving both the visitor and a station near the rail corridor.
// The stop index is already local. Only shortlisted line timetables are read.
function hubs(
  bus: BusIndex,
  rail: Rail,
  p: Point,
  far: Point,
  ends: number[],
  entries?: StationAccess,
  exclude?: Set<number>,
  avoid?: Avoid,
) {
  const near = new Map<number, number>()
  const point = (i: number): Point => [bus.stops[i][2], bus.stops[i][3]]
  const stops: number[] = []
  for (let i = 0; i < bus.stops.length; i++) {
    if (Math.abs(bus.stops[i][3] - p[1]) > 0.0064) continue
    const d = distance(point(i), p)
    if (d <= 700)
      for (const line of bus.stops[i][4])
        if (!exclude?.has(line)) near.set(line, Math.min(d, near.get(line) ?? Infinity))
  }
  if (!near.size) return []
  for (let i = 0; i < bus.stops.length; i++) if (bus.stops[i][4].some((l) => near.has(l))) stops.push(i)
  const choices = new Map<number, Hub>()
  const lines = rail.stations.map(() => new Set<string>())
  for (const [u, v, line] of rail.shapes) {
    if (avoid?.includes(lineToken(line))) continue
    lines[u].add(line)
    lines[v].add(line)
  }
  const targets = new Set(ends.flatMap((i) => [...lines[i]]))
  rail.stations.forEach(([, x, y], id) => {
    if (
      (entries && !entries[id]) ||
      !lines[id].size ||
      avoid?.includes(stationToken(rail.stations[id][0]))
    )
      return
    const station: Point = [x, y]
    const ride = distance(p, station),
      tail = distance(far, station)
    if (ride < 450 || tail < 400 || ride + tail > distance(p, far) * 1.6 + 1500) return
    const change = [...lines[id]].some((l) => targets.has(l)) ? 0 : 2200
    const doors = entries?.[id]
    for (const entry of doors?.length ? doors : [undefined]) {
      const location: Point = entry ? [entry[0], entry[1]] : station
      for (const i of stops) {
        if (Math.abs(bus.stops[i][3] - location[1]) > 0.003) continue
        const gap = distance(point(i), location)
        if (gap > 320) continue
        for (const line of bus.stops[i][4]) {
          const start = near.get(line)
          if (start === undefined) continue
          const score = ride * 1.6 + tail + change + start * 2 + gap * 4 + (entry && !entry[2] ? 150 : 0)
          if (score < (choices.get(id)?.score ?? Infinity))
            choices.set(id, { id, line, score, point: location, entry })
        }
      }
    }
  })
  return [...choices.values()].sort((a, b) => a.score - b.score).slice(0, 2)
}

type Bus = ReturnType<typeof busRouter>
type Train = ReturnType<typeof railRouter>
type Street = Parameters<typeof busRouter>[3]
export function transitRouter() {
  const cache = new Map<string, Choices>()
  return async function search(
    key: string,
    priority: Priority,
    maxWalk: number | undefined,
    signal: AbortSignal,
    rail: Rail,
    train: Train,
    bus: Bus,
    pin: (p: Point) => number,
    street: Street,
    a: number,
    b: number,
    u: number,
    v: number,
    start: Point,
    end: Point,
    date: string,
    departure: number,
    entries?: StationAccess,
    avoid?: Avoid,
  ) {
    if (departure < 0 || departure >= 1440) return
    signal.throwIfAborted()
    const result = (choices: Choices) => {
      const { fastest, cheapest, fewest, least } = choices
      return {
        ...choices[priority],
        accessible: !!entries,
        mode: priority,
        choices: {
          fastest: summary(fastest),
          cheapest: summary(cheapest),
          fewest: summary(fewest),
          least: summary(least),
        },
      }
    }
    if (avoid) key += '|' + avoid.join(',')
    const saved = cache.get(key)
    if (saved) return result(saved)
    const routes: Walk[] = []
    const direct = await train(a, b, u, v, date, departure, signal, undefined, avoid)
    if (direct) routes.push(direct)
    const data = await bus.index(signal)
    const exclude = avoid
      ? new Set(data.lines.flatMap(([id], i) => (avoid.includes('line:' + id) ? [i] : [])))
      : undefined
    for (const busFirst of [true, false]) {
      const candidates = rail.access[busFirst ? 1 : 0][busFirst ? b : a] ?? []
      const ends = candidates.map(([id]) => id).filter((id) => !entries || entries[id])
      if (!ends.length) continue
      const nearby = hubs(
        data,
        rail,
        busFirst ? start : end,
        busFirst ? end : start,
        ends,
        entries,
        exclude,
        avoid,
      )
      for (const hub of nearby) {
        signal.throwIfAborted()
        const platform = {
          id: hub.id,
          entry: hub.entry,
          side: busFirst ? ('start' as const) : ('end' as const),
        }
        const via = pin(hub.point)
        const railLeg = (time: number) => train(a, b, u, v, date, time, signal, platform, avoid)
        const busLeg = (time: number) =>
          bus(
            busFirst ? u : via,
            busFirst ? via : v,
            busFirst ? start : hub.point,
            busFirst ? hub.point : end,
            date,
            time,
            signal,
            false,
            { line: hub.line, hub: busFirst ? 'last' : 'first', street, exclude },
          )
        const first = await (busFirst ? busLeg : railLeg)(departure)
        if (!first || first.exitMinutes! > 10) continue
        // Finish the actual street approach before searching the next timetable.
        const wait = first.minutes + (busFirst ? 0 : entries ? 5 : 2)
        const last = await (busFirst ? railLeg : busLeg)(departure + wait)
        if (!last) continue
        const combined = join(first, last, wait, hub)
        if (combined) routes.push(combined)
      }
    }
    const buses = await bus(u, v, start, end, date, departure, signal, !!exclude, { street, exclude })
    if (buses) routes.push(buses)
    signal.throwIfAborted()
    const choices = rankJourneys(
      routes.filter(
        (r) => !(entries && r.steps) && !r.rides?.some((step) => avoid && blocked(avoid, step)),
      ),
      maxWalk,
    )
    if (!choices) return
    if (cache.size >= 3) cache.delete(cache.keys().next().value!)
    cache.set(key, choices)
    return result(choices)
  }
}
