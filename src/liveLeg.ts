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
// Find a walking segment, never the middle of a train line or an elevated
// road. Only retain the offset and a coarse compass direction, not the fix.
function walkingReference(leg: RouteLeg, x: number, z: number) {
  let best = 800,
    result: { meters: number; direction: string; fraction: number } | undefined
  for (const part of leg.sections) {
    if (part.kind !== 'walk') continue
    for (let i = part.start + 1; i <= part.end; i++) {
      const [a, b] = leg.points[i - 1],
        [u, v] = leg.points[i]
      const dx = u - a,
        dz = v - b
      const ratio = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz || 1)))
      const east = a + ratio * dx - x,
        north = z - b - ratio * dz
      const d = Math.hypot(east, north)
      if (d >= best) continue
      best = d
      const bearing = Math.round((Math.atan2(east, north) * 4) / Math.PI)
      result = {
        meters: Math.round(d),
        direction: [
          'north',
          'northeast',
          'east',
          'southeast',
          'south',
          'southwest',
          'west',
          'northwest',
        ][(bearing + 8) % 8],
        fraction: (leg.offsets[i - 1] + ratio * (leg.offsets[i] - leg.offsets[i - 1])) / leg.length,
      }
    }
  }
  return result
}
export function matchPosition(
  leg: RouteLeg,
  coords: Pick<GeolocationCoordinates, 'longitude' | 'latitude' | 'accuracy'>,
  now: number,
):
  | { error: string; rejoin?: ReturnType<typeof walkingReference> }
  | { section: string; fraction: number; left: number; eta?: number; warning?: string } {
  if (
    ![coords.longitude, coords.latitude, coords.accuracy].every(Number.isFinite) ||
    coords.accuracy < 0 ||
    coords.accuracy > 120
  )
    return { error: 'Location is too imprecise. Try again outside.' }
  const [x, z] = local([coords.longitude, coords.latitude])
  const match = nearestOnRoute([leg], ([x, y]) => [x, y, 1], x, z, Math.max(55, coords.accuracy + 35))
  if (!match)
    return {
      error: 'You appear to be away from this route. Check your starting stop.',
      rejoin: coords.accuracy <= 60 ? walkingReference(leg, x, z) : undefined,
    }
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
