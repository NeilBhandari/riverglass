export type Notice = {
  id: string
  title: string
  text: string
  severity: number
  lines: string[]
  stations: string[]
  system: boolean
}
export type Bulletin = { asOf: string; notices: Notice[]; status: Record<string, string> }
export function wantsAlerts(data: unknown) {
  return (
    !!data &&
    typeof data === 'object' &&
    Object.keys(data).length === 1 &&
    'ctaAlerts' in data &&
    data.ctaAlerts === true
  )
}
const rail: Record<string, string> = {
  blue: 'Blue',
  red: 'Red',
  purple: 'P',
  brown: 'Brn',
  green: 'G',
  yellow: 'Y',
  pink: 'Pink',
  orange: 'Org',
}
export function routeId(line: string) {
  const bus = line.match(/^#([A-Za-z0-9]+)\b/)
  const name = line.replace(/ line$/i, '').toLowerCase()
  return bus?.[1] ?? (Object.hasOwn(rail, name) ? rail[name] : '')
}
type Ride = { line: string; from: string; to: string; vehicle: 'bus' | 'train' }
export function station(s: string) {
  return s
    .toLowerCase()
    .split(' (')[0]
    .replace(/\s+(?:station|stop)$/, '')
    .replace(/[^a-z0-9]+/g, '')
}
// Saved constraints contain only public service identifiers. Station exclusions
// apply to boarding, transfers and exits, including duplicate station names.
export type Avoid = string[]
export const lineToken = (line: string) => 'line:' + routeId(line)
export const stationToken = (name: string) => 'station:' + station(name)
export function validAvoid(v: unknown): v is Avoid {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    v.length <= 12 &&
    v.every(
      (s) => typeof s === 'string' && /^(?:line:[a-zA-Z0-9]{1,8}|station:[a-z0-9]{1,80}|doors)$/.test(s),
    ) &&
    new Set(v).size === v.length
  )
}
export function blocked(avoid: Avoid, r: Ride) {
  return (
    avoid.includes(lineToken(r.line)) ||
    (r.vehicle === 'train' &&
      (avoid.includes(stationToken(r.from)) || avoid.includes(stationToken(r.to))))
  )
}
export function relevant(b: Bulletin, rides: Ride[]) {
  const lines = new Set(rides.map((r) => routeId(r.line)).filter(Boolean))
  const stations = new Set(
    rides
      .filter((r) => r.vehicle === 'train')
      .flatMap((r) => [station(r.from), station(r.to)])
      .filter(Boolean),
  )
  return b.notices
    .filter(
      (n) =>
        n.system ||
        n.lines.some((s) => lines.has(s)) ||
        n.stations.some((s) => stations.has(station(s))),
    )
    .sort((a, b) => b.severity - a.severity)
}
