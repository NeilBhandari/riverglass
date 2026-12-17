import { validTrip, interests, type Trip } from '../shared/profile.ts'
import { ranks } from './routePreferences.ts'

const key = 'riverglass.chicago.defaults.v1'
// Whitelist public category names and structured pace and route choices only.
export function travelDefaults(p: Trip): Trip {
  const selected = p.interests?.filter((label) => interests.some((s) => s === label))
  return {
    ...(selected?.length && { interests: selected }),
    ...(p.pace && { pace: p.pace }),
    ...(p.transport && { transport: p.transport }),
    ...(p.walking && { walking: p.walking }),
    ...(p.routeBy && { routeBy: p.routeBy }),
    ...(p.maxWalk && { maxWalk: p.maxWalk }),
    ...(p.noDrive && { noDrive: true }),
  }
}
export function describeDefaults(p: Trip) {
  return [
    p.pace,
    p.transport,
    p.walking,
    p.routeBy && ranks[p.routeBy],
    p.maxWalk && p.maxWalk + ' min walking limit',
    p.noDrive && 'No driving',
    ...(p.interests ?? []),
  ]
    .filter(Boolean)
    .join(' · ')
}
export function savedDefaults() {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (data && validTrip(data)) {
      const safe = travelDefaults(data)
      if (Object.keys(safe).length) return safe
    }
  } catch {
    /* Storage is optional. */
  }
}
export function remember(p?: Trip) {
  try {
    if (p) localStorage.setItem(key, JSON.stringify(travelDefaults(p)))
    else localStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}
