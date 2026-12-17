import type { Trip } from '../shared/profile.ts'
import { note } from './guide.ts'
import { getItem } from './discovery.ts'
import { labels, schedule, type Plan } from './itinerary.ts'
import { routedIds } from './pedestrian.ts'
import { blank, checkJourney, decode, type Journey } from './trips.ts'
import type { Mode } from './walkEngine.ts'

type Stop = [string, number, Mode | null]
type Row = [number, Stop[]]
export const sharePrefix = '#trip=1.'
const limit = 6000
// Build a public projection from scratch. No user text, dates, bookings,
// private pins or account identifiers enter the URL.
let allowed: Set<string> | undefined
function publicStop(id: string) {
  allowed ??= new Set(routedIds)
  return (
    typeof id === 'string' &&
    (allowed.has(id) || (id.startsWith('poi/') && !!getItem(id) && !!note(getItem(id)))) &&
    getItem(id)?.kind !== 'hotel' &&
    !!getItem(id)
  )
}
function expand(count: number, rows: Row[]) {
  const profile: Trip = {
    days: count,
    start: 'Flexible',
    travelers: 1,
    budget: 'Flexible',
    interests: ['Open to ideas'],
    pace: 'Balanced',
    transport: 'Flexible',
    walking: 'Flexible',
    hotel: 'Already arranged',
    notes: 'None',
  }
  const plan: Plan = {
    profile,
    stays: [],
    staysEdited: true,
    days: {},
    title: 'Shared Chicago trip',
  }
  if (!Number.isSafeInteger(count) || count < 1 || !Array.isArray(rows) || !rows.length) throw Error()
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 2) throw Error()
    const [day, stops] = row
    if (
      !Number.isSafeInteger(day) ||
      day < 1 ||
      day > count ||
      plan.days[day] ||
      !Array.isArray(stops) ||
      !stops.length
    )
      throw Error()
    const modes: Record<string, Mode> = {}
    const seen = new Map<string, number>()
    plan.days[day] = {
      edited: true,
      modes,
      stops: stops.map((stop, i) => {
        if (!Array.isArray(stop) || stop.length !== 3) throw Error()
        const [id, duration, mode] = stop
        if (
          !publicStop(id) ||
          (mode !== null && (typeof mode !== 'string' || !Object.hasOwn(labels, mode)))
        )
          throw Error()
        if (i) {
          const pair = stops[i - 1][0] + '|' + id
          const n = seen.get(pair) ?? 0
          seen.set(pair, n + 1)
          if (mode) modes[pair + '|' + n] = mode
        }
        return { id, duration }
      }),
    }
  }
  const item = { ...blank(), title: plan.title, profile, plan, day: rows[0][0] }
  if (!checkJourney(item)) throw Error()
  return item
}
export function shareTrip(plan: Plan, base: string) {
  const rows: Row[] = []
  let omitted = 0
  for (const [day, data] of Object.entries(plan.days)) {
    const { connections } = schedule(plan, +day, () => undefined)
    const stops: Stop[] = []
    data.stops.forEach((s, i) => {
      if (!s.id || !publicStop(s.id)) {
        omitted++
        return
      }
      const leg = connections[i]
      const mode = leg && leg.from === stops.at(-1)?.[0] ? leg.mode : null
      stops.push([s.id, s.duration, mode])
    })
    if (stops.length) rows.push([+day, stops])
  }
  if (!rows.length) return
  const item = expand(plan.profile.days!, rows)
  let url = ''
  const body = JSON.stringify([plan.profile.days, rows])
  if (/^https?:/.test(base) && body.length <= limit) {
    const text = btoa(body).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
    const candidate = base.split(/[?#]/)[0] + sharePrefix + text
    if (candidate.length <= limit) url = candidate
  }
  return { item, url, omitted }
}
export function readLink(hash: string): Journey {
  try {
    if (!hash.startsWith(sharePrefix) || hash.length > limit) throw Error()
    const raw = hash.slice(sharePrefix.length)
    if (!/^[a-zA-Z0-9_-]+$/.test(raw)) throw Error()
    const data = decode(atob(raw.replaceAll('-', '+').replaceAll('_', '/')))
    if (Array.isArray(data) && data.length === 2) return expand(data[0], data[1])
  } catch {
    /* Never commit an unverified URL. */
  }
  throw Error('This link is incomplete or needs the full Chicago edition. Your trips are unchanged.')
}
