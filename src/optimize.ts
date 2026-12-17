import { travelWindow } from './travel.ts'
import { cutoff, type Timing } from '../shared/timing.ts'
import { distance, getItem } from './discovery.ts'
import { fit, weekday, visitHours } from './hours.ts'
import type { Activity, Plan, PlaceRef } from './itinerary.ts'
import { fact } from './theme.ts'

export function dayTiming(plan: Plan, n: number) {
  return travelWindow(plan.profile, n, plan.stays, plan.days[n]?.timing)
}
export function mealTarget(stop: Activity, index: number, timing: Timing) {
  if (!stop.id || getItem(stop.id)?.kind !== 'restaurant') return 0
  if ((timing.start >= 840 && cutoff(timing) >= 1080 + stop.duration) || index >= 4) return 1080
  return index > 0 || timing.start >= 600 ? 720 : 0
}
export function slotFor(
  stop: Activity,
  earliest: number,
  target: number,
  day: number | undefined,
  deadline: number,
  profile?: Plan['profile'],
  dayNumber?: number,
) {
  const open = visitHours(stop.id, day, profile, false, dayNumber)
  const floor = Math.max(earliest, stop.id ? (fact({ id: stop.id })?.earliest ?? 0) : 0)
  const ideal = Math.max(target, floor)
  const time =
    stop.time ??
    fit(open, ideal, stop.duration, deadline) ??
    fit(open, floor, stop.duration, deadline) ??
    fit(open, ideal, stop.duration, 2880) ??
    fit(open, floor, stop.duration, 2880) ??
    floor
  const outside = !!open && fit(open, time, stop.duration, 2880) !== time
  return { time, outside, closed: open?.length === 0 }
}
// This bounded comparison never requests route tiles. Use the actual street
// network once the order is chosen. Calendar dates are local Chicago dates.
export function orderStops(plan: Plan, n: number, generated = false) {
  const d = plan.days[n]
  const stops = d?.stops ?? []
  const timing = dayTiming(plan, n)
  const date = weekday(plan.profile.start, n)
  const hotel = (night: number) => plan.stays.find((s) => s.from <= night && night < s.until)
  const start = hotel(n - 1),
    finish = hotel(n)
  const meters = (a: PlaceRef | undefined, b: PlaceRef | undefined) =>
    a?.id && b?.id ? distance(getItem(a.id).point, getItem(b.id).point) : 0
  const travel = (m: number) =>
    Math.ceil(m / (plan.profile.transport === 'Walk' ? 70 : m > 1400 ? 190 : 78))
  const deadline = cutoff(timing)
  function score(order: Activity[]) {
    let at = timing.start,
      last: PlaceRef | undefined = start,
      total = 0,
      penalty = 0
    for (let i = 0; i < order.length; i++) {
      const s = order[i],
        m = meters(last, s)
      total += m
      const arrive = at + travel(m) + (i ? timing.buffer : 0)
      const meal = mealTarget(s, i, timing)
      const { time, outside } = slotFor(s, arrive, meal, date, deadline, plan.profile, n)
      if (outside) penalty += 100000
      if (time < arrive) penalty += 100000 + (arrive - time) * 500
      if (meal) penalty += Math.max(0, meal - time, time - meal - 120) * 90
      penalty += Math.max(0, time - arrive - 30) * 8
      at = Math.max(time + s.duration, arrive)
      last = s
    }
    const back = meters(last, finish)
    return {
      meters: total + back,
      score: total + back + penalty + Math.max(0, at + travel(back) - deadline) * 400,
    }
  }
  if (
    !d ||
    stops.length < 2 ||
    stops.length > 12 ||
    Object.keys(d.modes ?? {}).length ||
    stops.some((s) => !s.id)
  )
    return
  const before = score(stops)
  let current = stops,
    best = before
  // Never swap a meal, cross a booking or move a time fixed by the user.
  const fixed = (s: Activity) => s.time !== undefined || getItem(s.id!).kind === 'restaurant'
  for (let pass = 0; pass < 3; pass++) {
    const base = current
    for (let i = generated && plan.profile.theme ? 1 : 0; i < stops.length; i++) {
      if (fixed(base[i])) continue
      for (let j = i + 1; j < base.length; j++) {
        if (base[j].time !== undefined) break
        if (fixed(base[j])) continue
        const candidate = base.slice()
        ;[candidate[i], candidate[j]] = [base[j], base[i]]
        const cost = score(candidate)
        if (cost.score + 80 < best.score) {
          current = candidate
          best = cost
        }
      }
    }
    if (base === current) break
  }
  if (current === stops) return
  return { stops: current, saved: Math.round(before.meters - best.meters) }
}
