import { cutoff } from '../shared/timing.ts'
import { extraPlaces } from './cityData.ts'
import { distance, getItem, type Item } from './discovery.ts'
import { conditions, type Hour } from './forecast.ts'
import {
  fold,
  cuisine,
  outdoor,
  preferences,
  sectionOf,
  serves,
  summary,
  themed,
  typeOf,
  within,
} from './guide.ts'
import { fit, visitHours, weekday } from './hours.ts'
import { nameOf, setDay, type Activity, type Plan, type schedule } from './itinerary.ts'
import { routedIds } from './pedestrian.ts'
import { interestsFor } from './suggestions.ts'
import { eligible, fact, seasonalMismatch } from './theme.ts'
import { hasTag, venueKey } from './venueInfo.ts'

export type Today = ReturnType<typeof schedule>
const exterior = new Set([
  ...outdoor,
  'playground',
  'mural',
  'historic_exterior',
  'memorial',
  'public_bookcase',
  'zoo',
  'boat_rental',
  'water_park',
  'theme_park',
  'viewpoint',
  'marina',
])
const interior = new Set([
  'library',
  'gallery',
  'museum',
  'arts_centre',
  'bowling_alley',
  'amusement_arcade',
  'aquarium',
  'planetarium',
])
export const outside = (item: Item) =>
  exterior.has(typeOf(item)) ||
  /\b(zoo|rooftop|riverwalk|skyline walk|pier park|patio|beach|outdoor|trail|plaza)\b/i.test(
    item.name + ' ' + (fact(item)?.label ?? ''),
  )
export const inside = (item: Item) =>
  !outside(item) &&
  (interior.has(typeOf(item)) || hasTag(item, 'Indoor seating')) &&
  !/\b(open.air|outdoor|sculpture park|garden)\b/i.test(item.name)
export function dining(item: Item) {
  return (
    !!fact(item)?.dinner ||
    ['restaurant', 'fast_food', 'food_court', 'cafe', 'bakery', 'coffee'].includes(typeOf(item))
  )
}
function fullMeal(item: Item) {
  return (
    dining(item) &&
    (typeOf(item) !== 'cafe'
      ? !['bakery', 'coffee'].includes(typeOf(item))
      : !!cuisine(item) &&
        !/\b(coffee|tea|dessert|ice cream|bubble tea)\b/i.test(cuisine(item).replaceAll('_', ' ')))
  )
}

export function betterTime(
  plan: Plan,
  day: number,
  today: Today,
  index: number,
  hours: Hour[],
  earliest = 0,
) {
  const row = today.stops[index]
  if (
    !row?.stop.id ||
    row.stop.locked ||
    today.missing ||
    !conditions(hours, row.time, row.stop.duration).hour?.risk
  )
    return
  const prev = today.stops[index - 1],
    next = today.stops[index + 1],
    buffer = today.timing.buffer
  const from =
    (prev ? prev.time + prev.stop.duration + (prev.stop.waitAfter ?? 0) + buffer : today.timing.start) +
    (row.leg?.minutes ?? 0)
  const until = next
    ? next.time - buffer - (next.leg?.minutes ?? 0)
    : cutoff(today.timing) - (today.back?.minutes ?? 0)
  const item = getItem(row.stop.id)
  const open = visitHours(item.id, weekday(plan.profile.start, day), plan.profile, dining(item), day)
  let best: number | undefined
  for (
    let t = Math.ceil(Math.max(from, earliest, fact(item)?.earliest ?? 0) / 15) * 15;
    t + row.stop.duration <= until;
    t += 15
  ) {
    if (best !== undefined && Math.abs(t - row.time) >= Math.abs(best - row.time)) continue
    if (conditions(hours, t, row.stop.duration).clear && fit(open, t, row.stop.duration) === t) best = t
  }
  return best
}

const windows = [
  { name: 'Breakfast', from: 420, until: 645, target: 510, duration: 40 },
  { name: 'Lunch', from: 675, until: 900, target: 750, duration: 60 },
  { name: 'Dinner', from: 1020, until: 1320, target: 1110, duration: 75 },
]
export type Slot = { index: number; time: number; duration: number; meal?: string }
export function meals(today: Today) {
  const { stops, timing } = today
  const bookings = stops.flatMap(({ stop, time }, index) =>
    stop.id && dining(getItem(stop.id))
      ? [{ index, time, item: getItem(stop.id), duration: stop.duration }]
      : [],
  )
  const gaps: { name: string; slots: Slot[] }[] = []
  for (const w of windows) {
    const end = Math.min(w.until, cutoff(timing))
    if (
      end - Math.max(w.from, timing.start) < w.duration ||
      bookings.some(
        (b) =>
          b.time >= w.from &&
          b.time < w.until &&
          (w.name === 'Breakfast' || (fullMeal(b.item) && b.duration >= 30)),
      )
    )
      continue
    const slots: Slot[] = []
    for (let i = 0; i <= stops.length; i++) {
      const before = stops[i - 1],
        after = stops[i]
      const first = Math.max(
        w.from,
        before
          ? before.time + before.stop.duration + (before.stop.waitAfter ?? 0) + timing.buffer
          : timing.start,
      )
      const last = Math.min(end, after ? after.time - timing.buffer : end) - w.duration
      if (last >= first)
        slots.push({
          index: i,
          time: Math.min(last, Math.max(first, w.target)),
          duration: w.duration,
          meal: w.name,
        })
    }
    gaps.push({ name: w.name, slots })
  }
  return { bookings, gaps }
}

export type Choice = Slot & { id: string; detail: string; move?: boolean }
export function previewDay(plan: Plan, day: number, choice: Choice) {
  const stops = plan.days[day]?.stops.slice() ?? []
  const { index, id, time, duration, meal, move } = choice
  if (!meal && (!stops[index] || stops[index].locked)) return
  const stop: Activity = move ? { ...stops[index], time } : { id, time, duration }
  stops.splice(index, meal ? 0 : 1, stop)
  return setDay(plan, day, stops)
}

// One short, cancellable search per tap. Compare by straight-line distance
// before asking the route worker to check a single preview.
export async function findIdeas(
  plan: Plan,
  day: number,
  today: Today,
  slots: Slot[],
  signal: AbortSignal,
  nearbyMeters?: number,
) {
  if (!slots.length || signal.aborted) return []
  const meal = slots[0].meal
  const p = plan.profile,
    dow = weekday(p.start, day)
  const old = meal ? undefined : today.stops[slots[0].index]?.stop
  if (old?.locked) return []
  const original = old?.id ? getItem(old.id) : undefined
  const sameMeal = original && dining(original)
  const tags = interestsFor(plan, day)
  const keep = original ? tags(original) : []
  const skip = fold(p.avoid ?? ''),
    exclude = preferences(skip)
  const taste = preferences([p.theme, p.must, ...(p.wishes ?? []).map((w) => w.theme)].join(' ')).food
  const seen = new Set(
    Object.values(plan.days).flatMap((d) =>
      d.stops.map((s) => (s.id ? venueKey(getItem(s.id)) : fold(nameOf(s)))),
    ),
  )
  const candidates = slots.map((slot) => {
    const a = slot.index ? today.stops[slot.index - 1].stop : today.start
    const b = today.stops[slot.index + (meal ? 0 : 1)]?.stop ?? today.end
    const anchors = [a, b].flatMap((s) => (s?.id ? [getItem(s.id).point] : []))
    return { slot, anchors }
  })
  const best: { score: number; key: string; choice: Choice }[] = []
  let end = performance.now() + 5,
    i = 0
  for (const id of [...routedIds, ...extraPlaces.keys()]) {
    if (++i % 64 === 0 && performance.now() > end) {
      await new Promise<void>((r) => setTimeout(r, 0))
      end = performance.now() + 5
    }
    if (signal.aborted) return []
    const item = getItem(id)
    if (!item?.place || (meal ? !dining(item) : !inside(item)) || !sectionOf(item)) continue
    const kind = typeOf(item)
    if (
      (meal && meal !== 'Breakfast' && !fullMeal(item)) ||
      (!meal && (!!sameMeal !== dining(item) || (original && fullMeal(original) && !fullMeal(item))))
    )
      continue
    if (
      !eligible(item, p, dow) ||
      seasonalMismatch(item, p, day, '') ||
      (skip &&
        (skip.includes(fold(kind)) ||
          skip.includes(fold(item.name)) ||
          fold(item.name).includes(skip) ||
          (exclude.food && serves(item, exclude.food)) ||
          (exclude.area && within(item, exclude.area)) ||
          exclude.themes.some((t) => themed(item, t))))
    )
      continue
    const key = venueKey(item)
    if (seen.has(key)) continue
    const open = visitHours(id, dow, p, !!meal || !!sameMeal, day)
    const info = fact(item)
    for (const { slot, anchors } of candidates) {
      const { duration, index } = slot
      let time = slot.time
      const ds = anchors.map((pt) => distance(pt, item.point))
      const meters = original ? distance(original.point, item.point) : ds.length ? Math.min(...ds) : 0
      if (meters > (nearbyMeters ?? (p.walking === 'Short walks' ? 1200 : 4500))) continue
      if (nearbyMeters && ds.length && ds[0] > nearbyMeters && (index || today.start)) continue
      // Reserve both walks and the chosen buffer. Actual station and road
      // times are checked again before the user can confirm a preview.
      if (meal) {
        const prev = today.stops[index - 1],
          next = today.stops[index]
        const speed = p.transport === 'Walk' ? 65 : 85
        const first = prev
          ? prev.time + prev.stop.duration + (prev.stop.waitAfter ?? 0) + today.timing.buffer
          : today.timing.start
        const last = next ? next.time - today.timing.buffer : cutoff(today.timing)
        const window = windows.find((w) => w.name === meal)!
        const start = Math.max(
          window.from,
          info?.earliest ?? 0,
          first + ((index ? prev.stop : today.start)?.id ? ds[0] / speed : 0),
        )
        const limit = Math.min(
          window.until,
          last - ((next?.stop ?? today.end)?.id ? ds.at(-1)! / speed : 0),
        )
        const earliest = Math.ceil(start / 5) * 5
        const ideal = Math.max(earliest, Math.min(time, Math.floor((limit - duration) / 5) * 5))
        const possible = fit(open, ideal, duration, limit) ?? fit(open, earliest, duration, limit)
        if (possible === undefined) continue
        time = possible
      }
      if ((info?.earliest ?? 0) > time || fit(open, time, duration) !== time) continue
      const reasons = tags(item)
      const matches = reasons.filter((t) => !original || keep.includes(t))
      const extra = ds.length === 2 ? Math.max(0, ds[0] + ds[1] - distance(anchors[0], anchors[1])) : 0
      const score =
        meters +
        extra +
        Math.abs(time - slot.time) * 7 -
        (open ? 1000 : 0) -
        (matches.length ? 750 : 0) -
        (taste && serves(item, taste) ? 1800 : 0) -
        (meal === 'Breakfast' && ['cafe', 'bakery', 'coffee'].includes(kind) ? 600 : 0) -
        (meal && meal !== 'Breakfast' && kind === 'restaurant' ? 400 : 0) -
        (info?.booking ? 160 : 0)
      if (best.length === 3 && score >= best[2].score) continue
      const duplicate = best.findIndex((b) => b.key === key)
      if (duplicate >= 0) {
        if (best[duplicate].score <= score) continue
        best.splice(duplicate, 1)
      }
      const detail = [
        summary(item),
        meters
          ? (meters < 1000 ? Math.round(meters) + ' m' : (meters / 1000).toFixed(1) + ' km') +
            (original ? ' away' : ' from route')
          : '',
        matches[0],
        open && dow !== undefined ? 'Listed hours fit' : 'Check hours',
      ]
        .filter(Boolean)
        .join(' · ')
      best.push({ score, key, choice: { ...slot, time, id, detail } })
      best.sort((a, b) => a.score - b.score)
      best.length = Math.min(3, best.length)
    }
  }
  return best.map((b) => b.choice)
}
