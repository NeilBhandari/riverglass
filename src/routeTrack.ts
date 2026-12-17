import type { Mode, RideStep, Walk } from './walkEngine.ts'
import { local } from './district.ts'
import type { Point } from './geo.ts'
import { nameOf, type schedule } from './itinerary.ts'

type DayWalk = ReturnType<typeof schedule>
export type Section = {
  kind: 'walk' | 'bus' | 'train' | 'bike' | 'drive'
  label: string
  color: string
  start: number
  end: number
  fraction: number
  ride?: RideStep
}
const rail: Record<string, string> = {
  Blue: '#007bca',
  Red: '#d92640',
  Green: '#00874d',
  Pink: '#df559e',
  Brown: '#754727',
  Orange: '#ee7125',
  Purple: '#602e94',
  Yellow: '#edb600',
}
export function rideColor(ride: RideStep) {
  return ride.vehicle === 'bus' ? '#007f79' : (rail[ride.line] ?? '#4454aa')
}
export function sectionsFor(walk: Walk, offsets: number[]): Section[] {
  const sections: Section[] = []
  const kind = walk.mode === 'drive' || walk.mode === 'bike' ? walk.mode : 'walk'
  let start = 0
  function add(end: number, ride?: RideStep) {
    if (offsets[end] > offsets[start]) {
      const label = ride
        ? ride.vehicle === 'bus'
          ? ride.line.split(' ')[0]
          : ride.line + ' Line'
        : kind === 'drive'
          ? 'Drive'
          : kind === 'bike'
            ? 'Bike'
            : 'Walk'
      sections.push({
        kind: ride?.vehicle ?? kind,
        label,
        start,
        end,
        ride,
        fraction: offsets[start] / offsets.at(-1)!,
        color: ride
          ? rideColor(ride)
          : kind === 'bike'
            ? '#09894a'
            : kind === 'drive'
              ? '#713ec5'
              : '#224fbd',
      })
    }
    start = end
  }
  for (const ride of walk.rides ?? []) {
    add(ride.path[0])
    add(ride.path[1], ride)
  }
  add(offsets.length - 1)
  return sections
}
export function sectionAt(leg: RouteLeg, fraction: number) {
  // The exact boundary belongs to the next ride, including after a direct jump.
  for (let i = leg.sections.length - 1; i > 0; i--)
    if (leg.sections[i].fraction <= fraction) return leg.sections[i]
  return leg.sections[0]
}
export type RouteLeg = {
  sections: Section[]
  from: string
  to: string
  slot: number
  meters: number
  minutes: number
  points: Point[]
  offsets: number[]
  length: number
  connected: boolean
  mode?: Mode
  waypoints?: { label: string; fraction: number }[]
}
export type Jump = { index: number; fraction: number; play?: boolean }
export type Trace = (
  point?: Point,
  ahead?: Point,
  snap?: boolean,
  cinematic?: boolean,
  color?: string,
  close?: boolean,
) => void

// A route preview and its original often share most street geometry. Keep
// projections only as long as the immutable source path is still referenced.
const paths = new WeakMap<Walk['points'], Pick<RouteLeg, 'points' | 'offsets' | 'length'>>()
function geometry(path: Walk['points']) {
  const cached = paths.get(path)
  if (cached) return cached
  const points = path.map(local)
  const offsets = [0]
  for (let i = 1; i < points.length; i++) {
    const [x, z] = points[i],
      [px, pz] = points[i - 1]
    offsets.push(offsets[i - 1] + Math.hypot(x - px, z - pz))
  }
  const data = { points, offsets, length: offsets.at(-1)! }
  paths.set(path, data)
  return data
}
// The active walk owns its positions and distances. No mesh or tile lookup is
// needed to seek, even if the destination is far outside the current view.
export function routeTrack(day: DayWalk) {
  const track: RouteLeg[] = []
  const stops = day.stops.map((s) => s.stop)
  const visits = [day.start, ...stops, day.end]
  const legs = [...day.stops.map((s) => s.leg), day.back]
  let connected = false
  for (const [slot, walk] of legs.entries()) {
    const from = visits[slot],
      to = visits[slot + 1]
    if (!walk || !from || !to) {
      connected = false
      continue
    }
    if (!walk.meters) continue
    const { points, offsets, length } = geometry(walk.points)
    if (!(length > 0)) {
      connected = false
      continue
    }
    track.push({
      slot,
      from: nameOf(from),
      to: nameOf(to),
      points,
      offsets,
      length,
      connected,
      sections: sectionsFor(walk, offsets),
      meters: walk.meters,
      minutes: walk.minutes,
      mode: walk.mode,
      ...(walk.waypoints && {
        waypoints: walk.waypoints.map(({ label, index }) => ({
          label,
          fraction: offsets[index] / length,
        })),
      }),
    })
    connected = true
  }
  return track
}

// Binary search over cumulative geometric length, independent of how densely
// the router happened to sample each street. Use reported metres for display.
export function along(leg: RouteLeg, fraction: number): Point {
  const target = Math.max(0, Math.min(1, fraction)) * leg.length
  let lo = 0,
    hi = leg.points.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (leg.offsets[mid] <= target) lo = mid
    else hi = mid
  }
  const a = leg.points[lo],
    b = leg.points[hi]
  const t = (target - leg.offsets[lo]) / (leg.offsets[hi] - leg.offsets[lo] || 1)
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

// A route may double back or cross itself. Ties prefer the currently viewed leg.
type Screen = [x: number, y: number, depth: number]
export function nearestOnRoute(
  track: RouteLeg[],
  project: (p: Point) => Screen,
  x: number,
  y: number,
  radius: number,
  preferred = -1,
): Jump | undefined {
  let best = radius * radius
  let hit: Jump | undefined
  for (let index = 0; index < track.length; index++) {
    const leg = track[index]
    let a = project(leg.points[0])
    for (let i = 1; i < leg.points.length; i++) {
      const b = project(leg.points[i])
      if (a[2] > 0 && b[2] > 0) {
        const dx = b[0] - a[0],
          dy = b[1] - a[1]
        const u = Math.max(
          0,
          Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)),
        )
        const d = (x - a[0] - u * dx) ** 2 + (y - a[1] - u * dy) ** 2
        if (d < best || (index === preferred && d <= best + 0.01)) {
          // Undo perspective foreshortening before measuring along the street.
          const t = (u * a[2]) / ((1 - u) * b[2] + u * a[2])
          const at = leg.offsets[i - 1] + t * (leg.offsets[i] - leg.offsets[i - 1])
          best = d
          hit = { index, fraction: at / leg.length }
        }
      }
      a = b
    }
  }
  return hit
}

export function nearestTransfer(
  track: RouteLeg[],
  project: (p: Point) => Screen,
  x: number,
  y: number,
  radius: number,
) {
  let best = radius * radius
  let hit: Jump | undefined
  for (const [index, leg] of track.entries()) {
    for (const part of leg.sections) {
      if (!part.ride) continue
      for (const i of [part.start, part.end]) {
        const [px, py, depth] = project(leg.points[i])
        const d = (px - x) ** 2 + (py - y) ** 2
        if (depth > 0 && d < best) {
          best = d
          hit = { index, fraction: leg.offsets[i] / leg.length }
        }
      }
    }
  }
  return hit
}

export function advance(track: RouteLeg[], cursor: Jump, meters: number) {
  let { index, fraction } = cursor
  fraction += meters / track[index].meters
  while (fraction >= 1) {
    if (!track[index + 1]?.connected) return { index, fraction: 1, playing: false }
    fraction = ((fraction - 1) * track[index].meters) / track[index + 1].meters
    index++
  }
  return { index, fraction, playing: true }
}
