import type { Trip, Travel } from '../shared/profile.ts'
import { timingFor, cutoff, type Timing } from '../shared/timing.ts'
import { parseTime } from './editLanguage.ts'
import { clock } from './hours.ts'

// Keep arrival and departure times on the device. A daypart is an editable estimate.
export function readTravel(text: string) {
  const travel: Travel = {}
  const times =
    /\b(arriv(?:e|al|ing)|land(?:ing)?|depart(?:ing|ure)?|leav(?:e|ing)|check[ -]?in)\b(?:\s+(?:in chicago|on|at|around|about|is|by|after|the|(?:mon|tues|wednes|thurs|fri|satur|sun)day)){0,4}\s+(noon|midnight|morning|afternoon|evening|\d{1,2}(?::\d\d)?\s*[ap]\.?m\.?|\d{1,2}:\d\d)\b/gi
  for (const [, action, raw] of text.toLowerCase().matchAll(times)) {
    const n =
      parseTime(raw) ?? ({ morning: 600, afternoon: 840, evening: 1080 } as Record<string, number>)[raw]
    if (n !== undefined)
      travel[
        action.startsWith('check')
          ? 'checkIn'
          : /^(?:depart|leav)/.test(action)
            ? 'departure'
            : 'arrival'
      ] = n
  }
  const age = text.match(/\byoungest(?: (?:child|traveler|guest|kid))?(?: is| aged?|:)?\s+(\d{1,3})\b/i)
  if (age && +age[1] <= 120) travel.youngest = +age[1]
  return travel
}
export function travelWindow(p: Trip, n: number, stays: { from: number }[], custom?: Timing): Timing {
  const base = custom ?? p.timing ?? timingFor(p.pace)
  const t = p.travel
  if (!t) return base
  const transfer = t.transfer ?? 60
  const arrival = n === 1 && t.arrival !== undefined
  const checkIn =
    t.checkIn !== undefined && (stays.some((s) => s.from === n) || (n === 1 && p.days! > 1))
  const depart = n === p.days && t.departure !== undefined
  if (!arrival && !checkIn && !depart) return base
  const start = Math.min(
    1439,
    Math.max(base.start, arrival ? t.arrival! + transfer : 0, checkIn ? t.checkIn! + 30 : 0),
  )
  const end = depart ? Math.max(0, Math.min(cutoff(base), t.departure! - transfer)) : cutoff(base)
  const stop = Math.min(base.end, end)
  return { ...base, start: Math.min(start, end), end: stop, flex: Math.min(base.flex, end - stop) }
}
export function travelSummary(t?: Travel) {
  if (!t) return ''
  return [
    t.arrival !== undefined && 'Arrive ' + clock(t.arrival),
    t.departure !== undefined && 'Depart ' + clock(t.departure),
    t.checkIn !== undefined && 'Check in ' + clock(t.checkIn) + ' + 30 min',
    (t.arrival !== undefined || t.departure !== undefined) && (t.transfer ?? 60) + ' min transfer',
    t.youngest !== undefined && 'Youngest age ' + t.youngest,
  ]
    .filter(Boolean)
    .join(' · ')
}
