import type { Trip } from '../shared/profile.ts'
import { withChildren } from './theme.ts'
import { visitor } from './visitor.ts'
import { rawHours } from './guide.ts'
import { after } from '../shared/stay.ts'
import { specialHours, dateAt } from './visitDates.ts'
import { venueInfo } from './venueInfo.ts'

export type Interval = [number, number]
type Week = Interval[][]
const week = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
const cache = new Map<string, Week | null>()
const flexible = new WeakMap<Week, Interval[]>()
const supplemental = new Map([
  ['visit/scratchpad-chicago', 'We-Sa 11:00-18:00; Su 11:00-17:00'],
  ['node/11167197705', 'We-Su 10:00-18:00'],
])
// Unrecognized clauses, public holiday and seasonal exceptions must never be
// ignored. Decline the entire expression if any part is ambiguous.
export function parseWeek(raw: string): Week | null {
  if (!raw || raw.length > 512) return null
  if (raw === '24/7') return week.map(() => [[0, 1440]])
  const result: Week = week.map(() => [])
  const seen = new Set<number>()
  for (const part of raw.replace(/(\d),\s*(?=(?:Mo|Tu|We|Th|Fr|Sa|Su))/g, '$1;').split(';')) {
    const match = part
      .trim()
      .replace(/\s*,\s*/g, ',')
      .match(/^(?:([A-Za-z,-]+)\s+)?(off|closed|\d.*)$/)
    if (!match) return null
    const days = new Set<number>()
    for (const group of (match[1] || 'Mo-Su').split(',')) {
      const [a, b = a, ...extra] = group.split('-')
      const left = week.indexOf(a),
        right = week.indexOf(b)
      if (left < 0 || right < 0 || extra.length) return null
      for (let d = left; ; d = (d + 1) % 7) {
        days.add(d)
        if (d === right) break
      }
    }
    const intervals: Interval[] = []
    if (!['off', 'closed'].includes(match[2]))
      for (const range of match[2].split(',')) {
        const pair = range.match(/^(\d\d?):([0-5]\d)\s*-\s*(\d\d?):([0-5]\d)$/)
        if (!pair) return null
        const start = Number(pair[1]) * 60 + Number(pair[2])
        let end = Number(pair[3]) * 60 + Number(pair[4])
        if (start >= 1440 || end > 1440 || start === end) return null
        if (end < start) end += 1440
        intervals.push([start, end])
      }
    for (const d of days) {
      if (seen.has(d) && intervals.length) return null
      seen.add(d)
      result[d] = intervals.slice().sort((a, b) => a[0] - b[0])
    }
  }
  const full = result.map((hours, day) => {
    const open = hours.slice()
    for (const [, end] of result[(day + 6) % 7]) if (end > 1440) open.unshift([0, end - 1440])
    const merged: Interval[] = []
    for (const span of open) {
      const last = merged.at(-1)
      if (last && last[1] >= span[0]) last[1] = Math.max(last[1], span[1])
      else merged.push([...span])
    }
    return merged
  })
  return full
}
export function hoursOf(id?: string, kitchen = false) {
  if (!id) return null
  const data = visitor(id)
  const raw =
    (kitchen ? data?.kitchen : undefined) ?? data?.hours ?? supplemental.get(id) ?? rawHours(id)
  if (!raw) return null
  if (!cache.has(raw)) cache.set(raw, parseWeek(raw))
  return cache.get(raw)!
}
export function weekday(start?: string, day = 1) {
  return !start || start === 'Flexible'
    ? undefined
    : new Date(after(start, day - 1) + 'T12:00Z').getUTCDay()
}
export function windows(id: string | undefined, d: number | undefined, kitchen = false) {
  const hours = hoursOf(id, kitchen)
  if (!hours) return
  if (d !== undefined) return hours[d]
  // Flexible dates: look for a viable time on a possible day, never claim a
  // reservation or that the same interval applies every day.
  let ranges = flexible.get(hours)
  if (!ranges) {
    ranges = hours.flat().sort((a, b) => a[0] - b[0])
    flexible.set(hours, ranges)
  }
  return ranges
}
export function visitHours(
  id: string | undefined,
  d: number | undefined,
  p?: Trip,
  kitchen = false,
  dayNumber?: number,
): Interval[] | undefined {
  const usual = windows(id, d, kitchen)
  const date = dateAt(p?.start, dayNumber)
  const open = (id && date ? specialHours(id, date, usual) : undefined) ?? usual
  const end = id ? visitor(id)?.adultFrom : undefined
  if (
    !p ||
    !end ||
    !open ||
    !(p.travel?.youngest !== undefined ? p.travel.youngest < 21 : withChildren(p))
  )
    return open
  return open.filter(([a]) => a > 0 && a < end).map(([a, b]) => [a, Math.min(end, b)])
}
export function fit(open: Interval[] | undefined, earliest: number, duration: number, latest = 1440) {
  if (!open) return earliest + duration <= latest ? earliest : undefined
  for (const [start, end] of open) {
    const t = Math.max(start, earliest)
    if (t + duration <= Math.min(end, latest)) return t
  }
}
export function clock(n: number) {
  const h = Math.floor(n / 60) % 24
  return (
    (h % 12 || 12) +
    ':' +
    String(n % 60).padStart(2, '0') +
    (h >= 12 ? ' PM' : ' AM') +
    (n >= 1440 ? ' +' + Math.floor(n / 1440) + 'd' : '')
  )
}
function spans(ranges: Interval[]) {
  return !ranges.length
    ? 'Closed'
    : ranges
        .map(([a, b]) =>
          a === 0 && b === 1440 ? '24 hours' : clock(a) + '–' + (b === 1440 ? 'midnight' : clock(b)),
        )
        .join(' · ')
}
export function weeklyLabel(id: string) {
  const hours = hoursOf(id)
  if (!hours) return rawHours(id) ? 'Hours vary · check with venue' : 'Hours unknown'
  const groups = new Map<string, string[]>()
  for (const d of [1, 2, 3, 4, 5, 6, 0]) {
    const label = spans(hours[d])
    if (label === 'Closed') continue
    const days = groups.get(label) ?? []
    days.push(week[d])
    groups.set(label, days)
  }
  return (
    [...groups]
      .map(([label, days]) => (days.length === 7 ? 'Daily' : days.join(', ')) + ' ' + label)
      .join(' · ') || 'Closed'
  )
}
export function hoursSource(id: string, start?: string, day?: number) {
  const date = dateAt(start, day),
    hours = hoursOf(id)
  if (date && specialHours(id, date, hours?.[weekday(start, day)!])) return 'Date-specific hours'
  if (!hours) return 'Hours unconfirmed'
  if (visitor(id)?.hours || supplemental.has(id)) return 'Venue schedule'
  return venueInfo(id)?.source === 'Chicago Public Library' ? 'Library schedule' : 'Community map hours'
}
export function hoursLabel(id: string, d: number | undefined, start?: string, day?: number) {
  if (d === undefined) return weeklyLabel(id)
  const hours = hoursOf(id)
  const date = dateAt(start, day)
  const special = date && specialHours(id, date, hours?.[d])
  if (special) return week[d] + ' · ' + spans(special) + ' · Special schedule'
  return hours ? week[d] + ' · ' + spans(hours[d]) : weeklyLabel(id)
}
