import { getItem, distance, type Item } from './discovery.ts'
import {
  type Plan,
  category,
  nameOf,
  wishMatchers,
  plannedSlot,
  type Activity,
  schedule,
  setDay,
  clock,
} from './itinerary.ts'
import { venueKey } from './venueInfo.ts'
import { fit, visitHours, weekday } from './hours.ts'
import { bookingFit, eligible, fact, themeMatcher, seasonalMismatch } from './theme.ts'
import { fitsDay } from './conversation.ts'
import { typeOf, fold, summary, sectionOf } from './guide.ts'
import { routedIds } from './pedestrian.ts'
import { extraPlaces } from './cityData.ts'
import { cutoff } from '../shared/timing.ts'

export function interestsFor(plan: Plan, n: number) {
  const profile = plan.profile
  const single = themeMatcher(profile)
  const queries = wishMatchers(profile)
  return (item: Item) => {
    const matches: string[] = []
    profile.wishes?.forEach((w, i) => {
      if (fitsDay(profile, n, w.when) && queries[i](item))
        matches.push((w.who ? w.who + ' · ' : '') + w.theme)
    })
    if (profile.theme && single(item)) matches.push(profile.theme)
    const label = category(item)
    if (profile.interests?.includes(label)) matches.push(label)
    return matches
  }
}

export type Alternative = { id: string; label: string; detail: string }
// Called only on demand. No route requests for rejected candidates.
function* comparePlaces(
  plan: Plan,
  n: number,
  index: number,
  at: number,
): Generator<void, Alternative[]> {
  const stop = plan.days[n]?.stops[index]
  if (!stop?.id || stop.locked) return []
  const item = getItem(stop.id)
  const when = weekday(plan.profile.start, n)
  const reasons = interestsFor(plan, n)
  const old = reasons(item)
  const excluded = fold(plan.profile.avoid ?? '')
  const visited = new Set(
    Object.values(plan.days).flatMap((d) =>
      d.stops.map((s) => (s.id ? venueKey(getItem(s.id)) : fold(nameOf(s)))),
    ),
  )
  const best: { item: Item; score: number; detail: string }[] = []
  const label = category(item),
    kind = typeOf(item)
  let i = 0
  const goal = old.join(' ')
  for (const id of [...routedIds, ...extraPlaces.keys()]) {
    if (++i % 96 === 0) yield
    const other = getItem(id)
    if (
      !other.place ||
      other.kind === 'hotel' ||
      !sectionOf(other) ||
      !eligible(other, plan.profile, when) ||
      seasonalMismatch(other, plan.profile, n, goal)
    )
      continue
    const type = typeOf(other)
    const same =
      type === kind || (label === category(other) && !['Architecture', 'Shopping'].includes(label))
    const meters = distance(item.point, other.point)
    if (!same && (!old.length || meters > 8000)) continue
    if (
      visited.has(venueKey(other)) ||
      (excluded &&
        (excluded.includes(fold(type)) ||
          excluded.includes(fold(other.name)) ||
          fold(other.name).includes(excluded)))
    )
      continue
    const open = visitHours(id, when, plan.profile, other.kind === 'restaurant', n)
    if ((fact(other)?.earliest ?? 0) > at || fit(open, at, stop.duration) !== at) continue
    const overlap = reasons(other).filter((x) => old.includes(x))
    if (!same && !overlap.length) continue
    const score =
      meters - bookingFit(other, plan.profile) - (overlap.length ? 10000 : 0) - (open ? 350 : 0)
    if (best.length === 3 && best[2].score <= score) continue
    const detail = [
      overlap.length ? 'Matches ' + overlap.join(', ') : 'Similar stop',
      summary(other),
      ...(fact(other)?.entry === 'Free entry' ? ['Free entry'] : []),
      meters < 1000 ? Math.round(meters) + ' m away' : (meters / 1000).toFixed(1) + ' km away',
      open ? (when === undefined ? 'Check the date' : 'Within listed hours') : 'Hours unknown',
    ].join(' · ')
    const duplicate = best.findIndex((x) => venueKey(x.item) === venueKey(other))
    if (duplicate >= 0) {
      if (best[duplicate].score <= score) continue
      best.splice(duplicate, 1)
    }
    best.push({ item: other, score, detail })
    best.sort((a, b) => a.score - b.score)
    best.length = Math.min(3, best.length)
  }
  return best.map(({ item, detail }) => ({ id: item.id, label: item.name, detail }))
}

export function alternatives(...args: Parameters<typeof comparePlaces>) {
  const iterator = comparePlaces(...args)
  let result = iterator.next()
  while (!result.done) result = iterator.next()
  return result.value
}
export async function nearbyOptions(signal: AbortSignal, ...args: Parameters<typeof comparePlaces>) {
  const iterator = comparePlaces(...args)
  while (!signal.aborted) {
    const end = performance.now() + 6
    do {
      const result = iterator.next()
      if (result.done) return result.value
    } while (performance.now() < end)
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
  }
}

type Route = ReturnType<typeof schedule>
export const conflictCount = (v: Route) =>
  Number(v.late) + v.stops.reduce((n, s) => n + s.warnings.length, 0)
// Fit the actual legs and visit intervals in one forward pass. Keep all
// locked times. Only propose changing a regular pin if keeping it fails.
export function repairDay(plan: Plan, n: number, view: Route) {
  if (!conflictCount(view) || !view.stops.length || view.stops.length > 48) return
  const { timing } = view
  const date = weekday(plan.profile.start, n)
  const limit = cutoff(timing) - (view.back?.minutes ?? 0)
  for (const allowFixed of [false, true]) {
    // Latest feasible start at each stop, reserving time for everything after it.
    const latest: number[] = []
    let end = limit
    for (let i = view.stops.length - 1; i >= 0; i--) {
      const { stop, leg } = view.stops[i]
      const open = visitHours(stop.id, date, plan.profile, false, n) ?? [[0, 1440]]
      let last = -1
      for (const [a, b] of open) {
        const t = Math.min(end - (stop.waitAfter ?? 0), b) - stop.duration
        if (t >= a) last = Math.max(last, t)
      }
      latest[i] =
        stop.locked || (stop.time !== undefined && !allowFixed) ? Math.min(last, stop.time!) : last
      end = latest[i] - (leg?.minutes ?? 0) - (i ? timing.buffer : 0)
    }
    const stops: Activity[] = []
    const changes: string[] = []
    let next = timing.start
    for (const [i, { stop, time, leg }] of view.stops.entries()) {
      const open = visitHours(stop.id, date, plan.profile, false, n)
      const ready = Math.ceil((next + (leg?.minutes ?? 0) + (i ? timing.buffer : 0)) / 5) * 5
      const start = Math.max(
        next + (leg?.minutes ?? 0) + (i ? timing.buffer : 0),
        stop.id ? (fact({ id: stop.id })?.earliest ?? 0) : 0,
      )
      const fixed = stop.locked || (stop.time !== undefined && !allowFixed)
      const earliest = Math.ceil(start / 5) * 5
      const ceiling = latest[i] + stop.duration
      const at = fixed
        ? stop.time
        : (fit(open, Math.max(earliest, Math.min(time, latest[i])), stop.duration, ceiling) ??
          fit(open, earliest, stop.duration, ceiling))
      if (at === undefined || at < start || fit(open, at, stop.duration, limit) !== at) break
      next = at + stop.duration + (stop.waitAfter ?? 0)
      if (time !== at) changes.push(nameOf(stop) + ' · ' + clock(time) + ' → ' + clock(at))
      // Preserve automatic timing wherever the ordinary scheduler can reproduce this slot.
      const automatic =
        stop.time === undefined && plannedSlot(plan, n, stop, i, ready, date, timing).time === at
      stops.push(fixed || automatic ? stop : { ...stop, time: at })
    }
    if (changes.length && stops.length === view.stops.length)
      return { plan: setDay(plan, n, stops), changes }
  }
}
