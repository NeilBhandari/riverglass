import type { Wish } from '../shared/profile.ts'
import { cutoff } from '../shared/timing.ts'
import { extraPlaces } from './cityData.ts'
import { fitsDay } from './conversation.ts'
import { distance, getItem, type Item } from './discovery.ts'
import { sectionOf, summary } from './guide.ts'
import { fit, visitHours, weekday } from './hours.ts'
import { timeFor, wishMatchers, type Plan } from './itinerary.ts'
import { dayTiming } from './optimize.ts'
import { routedIds } from './pedestrian.ts'
import { bookingFit, eligible, fact, seasonalMismatch } from './theme.ts'
import { venueKey } from './venueInfo.ts'

export function requestsFor(plan: Plan) {
  const p = plan.profile
  const wishes: Wish[] = [...(p.wishes ?? [])]
  if (p.theme && !wishes.some((w) => w.theme === p.theme))
    wishes.push({ theme: p.theme, searches: p.searches })
  const matchers = wishMatchers({ ...p, wishes })
  return wishes.map((wish, i) => {
    let visit: { day: number; item: Item } | undefined
    for (const [n, d] of Object.entries(plan.days)) {
      if (!fitsDay(p, +n, wish.when)) continue
      const hit = d.stops.find(
        (s) => s.id && matchers[i](getItem(s.id)) && !seasonalMismatch(getItem(s.id), p, +n, wish.theme),
      )
      if (hit?.id) {
        visit = { day: +n, item: getItem(hit.id) }
        break
      }
    }
    return { wish, visit }
  })
}
export type Pick = { day: number; id: string; name: string; detail: string }
export type Ideas = { choices: Pick[]; message: string }

// Compare alternatives for one interest at a time. Search at most a week
// around the requested day, even on a very long or sparsely populated trip.
export async function ideasFor(
  plan: Plan,
  wish: Wish,
  day: number,
  signal: AbortSignal,
): Promise<Ideas | undefined> {
  const p = plan.profile,
    count = p.days!
  const first =
    typeof wish.when === 'number'
      ? wish.when
      : wish.when === 'late'
        ? Math.max(2, Math.floor(count * 0.6) + 1)
        : wish.when === 'last'
          ? count
          : wish.when === 'middle'
            ? Math.ceil(count / 3)
            : 1
  const numbers = [...new Set([day, ...Array.from({ length: 7 }, (_, i) => first + i)])].filter(
    (n) => n >= 1 && n <= count && fitsDay(p, n, wish.when),
  )
  if (!numbers.length)
    return {
      choices: [],
      message: 'No day matches that request. Check your dates or choose a different part of the trip.',
    }
  const blocks = numbers.map((n) => {
    const stops = plan.days[n]?.stops ?? []
    const timing = dayTiming(plan, n)
    const anchors = stops.flatMap((s) => (s.id ? [getItem(s.id).point] : []))
    return { day: n, timing, dow: weekday(p.start, n), anchors }
  })
  const [match] = wishMatchers({ ...p, wishes: [wish] })
  const [broad] = wishMatchers({ wishes: [wish] })
  const seen = new Set(
    Object.values(plan.days).flatMap((d) =>
      d.stops.flatMap((s) => (s.id ? [venueKey(getItem(s.id))] : [])),
    ),
  )
  const best: { key: string; rank: number; choice: Pick }[] = []
  let known = false,
    compatible = false,
    unused = false,
    available = false
  let end = performance.now() + 5,
    i = 0
  for (const id of [...routedIds, ...extraPlaces.keys()]) {
    if (signal.aborted) return
    if (++i % 64 === 0 && performance.now() >= end) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      if (signal.aborted) return
      end = performance.now() + 5
    }
    const item = getItem(id)
    if (!item?.place || item.kind === 'hotel' || !sectionOf(item)) continue
    const score = match(item)
    if (!score) {
      if (!known && broad(item)) known = true
      continue
    }
    known = compatible = true
    const key = venueKey(item)
    if (seen.has(key)) continue
    unused = true
    const meal = item.kind === 'restaurant' && /\b(dinner|supper|evening)\b/i.test(wish.theme)
    const minutes = timeFor(item)
    for (const block of blocks) {
      const { day: n, timing, dow, anchors } = block
      if (!eligible(item, p, dow) || seasonalMismatch(item, p, n, wish.theme)) continue
      const open = visitHours(id, dow, p, meal, n)
      const start = Math.max(timing.start, fact(item)?.earliest ?? 0, meal ? 1080 : 0)
      if (fit(open, start, minutes, cutoff(timing)) === undefined) continue
      available = true
      const meters = anchors.length
        ? Math.min(...anchors.map((pt) => distance(item.point, pt)))
        : undefined
      const rank =
        score * 4800 +
        bookingFit(item, p) +
        (n === day ? 800 : 0) +
        (open ? 300 : 0) -
        Math.min(meters ?? 2000, 16000)
      if (best.length === 3 && rank <= best[2].rank) continue
      const duplicate = best.findIndex((b) => b.key === key)
      if (duplicate >= 0) {
        if (best[duplicate].rank >= rank) continue
        best.splice(duplicate, 1)
      }
      const detail = [
        summary(item),
        meters !== undefined ? (meters / 1000).toFixed(1) + ' km from a stop' : '',
        open && dow !== undefined ? 'Listed hours fit the day' : 'Check hours',
      ]
        .filter(Boolean)
        .join(' · ')
      best.push({ key, rank, choice: { day: n, id, name: item.name, detail } })
      best.sort((a, b) => b.rank - a.rank)
      best.length = Math.min(3, best.length)
    }
  }
  const message = !known
    ? 'I couldn’t match that interest in the local guide. Try a related activity or a place name.'
    : !compatible
      ? 'The matches conflict with your group preferences. Check the visitor rules before choosing a place.'
      : !unused
        ? 'The matching places are already in your trip. Try a different activity.'
        : !available
          ? 'I found places, but their dates or opening times don’t fit the days checked. Try a different day.'
          : 'Choose a visit to review. Check travel time and existing plans before adding it.'
  return { choices: best.map((b) => b.choice), message }
}
