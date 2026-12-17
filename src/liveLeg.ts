import { nearestOnRoute, sectionAt, type RouteLeg } from './routeTrack.ts'
import { local } from './district.ts'
const timeInChicago = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
})
export function nowInChicago(now = new Date()) {
  const [h, m] = timeInChicago.format(now).split(':').map(Number)
  return h * 60 + m
}
export function matchPosition(
  leg: RouteLeg,
  coords: Pick<GeolocationCoordinates, 'longitude' | 'latitude' | 'accuracy'>,
  now: number,
):
  | { error: string }
  | { section: string; fraction: number; left: number; eta?: number; warning?: string } {
  if (!Number.isFinite(coords.accuracy) || coords.accuracy > 120)
    return { error: 'Location is too imprecise. Try again outside.' }
  const [x, z] = local([coords.longitude, coords.latitude])
  const match = nearestOnRoute([leg], ([x, y]) => [x, y, 1], x, z, Math.max(55, coords.accuracy + 35))
  if (!match) return { error: 'You appear to be away from this route. Check your starting stop.' }
  const { fraction } = match
  const section = sectionAt(leg, fraction)
  const left = Math.round(leg.meters * (1 - fraction))
  const base = { fraction, left, section: section?.label }
  if (left < 20) return { ...base, eta: now }
  const rides = leg.sections.filter((s) => s.ride && leg.offsets[s.end] > fraction * leg.length)
  if (!rides.length) {
    const duration = leg.sections.some((s) => s.ride)
      ? Math.ceil(left / 75)
      : Math.ceil(leg.minutes * (1 - fraction))
    return { ...base, eta: now + duration }
  }
  let time = now,
    at = fraction * leg.length
  for (const { start, end, ride } of rides) {
    if (!ride) continue
    const board = ride.boardAt / 60
    if (at <= leg.offsets[start]) {
      time += (leg.offsets[start] - at) / 75
      if (time > board)
        return {
          ...base,
          warning: 'You may miss ' + ride.line + ' at ' + ride.board + '. Check another departure.',
        }
    }
    const duration = (ride.alightAt - ride.boardAt) / 60
    const remaining = Math.min(1, (leg.offsets[end] - at) / (leg.offsets[end] - leg.offsets[start]))
    time = Math.max(ride.alightAt / 60, time + duration * remaining)
    at = leg.offsets[end]
  }
  return { ...base, eta: Math.ceil(time + (leg.length - at) / 75) }
}
export const makeTime = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
