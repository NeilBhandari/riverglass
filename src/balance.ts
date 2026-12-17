import {
  schedule,
  setDay,
  stayOn,
  moveStop,
  clock,
  nameOf,
  wishMatchers,
  type Plan,
  type Activity,
} from './itinerary.ts'
import { checkDays, inspectDay, type Today } from './tripCheck.ts'
import { getItem, distance } from './discovery.ts'
import { fitsDay } from './conversation.ts'
import { venueKey } from './venueInfo.ts'
import { dayTiming, orderStops } from './optimize.ts'
import { repairDay } from './suggestions.ts'
import { weekday, visitHours, fit } from './hours.ts'
import { cutoff } from '../shared/timing.ts'
import { seasonalMismatch } from './theme.ts'

export type Evaluate = <T>(calculate: () => T, signal: AbortSignal) => Promise<T>
export type Row = { name: string; time: number; locked?: boolean }
export function snapshot(plan: Plan, day: number, view: Today) {
  const r = inspectDay(plan, day, view)
  const rows: Row[] = view.stops.map((s) => ({
    name: nameOf(s.stop),
    time: s.time,
    locked: s.stop.locked,
  }))
  const span = Math.max(1, cutoff(view.timing) - view.timing.start)
  const effort =
    view.minutes +
    view.stops.reduce((s, v) => s + v.stop.duration, 0) +
    Math.max(0, rows.length - 1) * view.timing.buffer
  return {
    ...r,
    rows,
    effort,
    load: effort / span,
    late: Math.max(0, view.finish - cutoff(view.timing)),
    long: view.longWalk,
  }
}
export type Summary = ReturnType<typeof snapshot>
export type Difference = { from: Summary; to: Summary }
export type Proposal = {
  preview?: { view: Today; slot: number; day?: number }
  later?: { view: Today; slot: number; day: number }
  plan?: Plan
  diff: Difference[]
  notes: string[]
  issue?: string
  checked: number
  remaining: number
}
export type Notify = (step: string) => void
const pinned = (s: Activity) =>
  s.time !== undefined || s.locked || s.waitAfter || !s.id || getItem(s.id).kind === 'restaurant'
function changeable(plan: Plan, day: number) {
  const d = plan.days[day]
  return (
    !d ||
    (!Object.keys(d.modes ?? {}).length &&
      d.stops.length <= 12 &&
      !d.stops.some((s) => s.waitAfter || !s.id))
  )
}
function cost(s: Summary) {
  const pressure = Math.max(0, s.load - 0.65)
  return (
    10000 * s.issues.length +
    Math.min(2000, s.late * 5) +
    s.minutes +
    s.walkingMinutes * 0.25 +
    Math.min(650, pressure * pressure * 500)
  )
}
function safe(old: Summary, next: Summary) {
  return (
    !old.missing &&
    !next.missing &&
    next.late <= old.late &&
    (!next.long || old.long) &&
    next.issues.every((w) => old.issues.includes(w)) &&
    (!next.sample || old.sample)
  )
}
const point = (s?: { id?: string }) => (s?.id ? getItem(s.id).point : undefined)
function detour(plan: Plan, n: number, stops: Activity[], i: number, item: Activity) {
  const a = point(i ? stops[i - 1] : stayOn(plan, n - 1)),
    b = point(stops[i] ?? stayOn(plan, n)),
    p = point(item)!
  return (a ? distance(a, p) : 0) + (b ? distance(p, b) : 0) - (a && b ? distance(a, b) : 0)
}
function move(plan: Plan, from: number, index: number, to: number, at: number) {
  const moved = moveStop(plan, from, index, to, at)
  return plan.memory?.day === from && plan.memory.index === index
    ? { ...moved, memory: { day: to, index: at } }
    : moved
}
// Restrict any one comparison to nearby dates and rank insertions cheaply.
// Every accepted proposal is checked with the real, time-dependent scheduler.
function moves(
  plan: Plan,
  from: number,
  dates: number[],
  data: Map<number, Summary>,
  includeOpen: boolean,
  matches: ReturnType<typeof wishMatchers>,
) {
  const src = data.get(from)!,
    stops = plan.days[from]?.stops ?? []
  if (!changeable(plan, from) || src.missing || stops.length < 2) return []
  const options: { index: number; to: number; at: number; rank: number }[] = []
  const targets = new Set(dates)
  if (includeOpen) {
    targets.add(from + 1)
    targets.add(from - 1)
  }
  for (const to of targets) {
    if (to < 1 || to > plan.profile.days! || to === from || !changeable(plan, to)) continue
    const dest = plan.days[to]?.stops ?? [],
      prior = data.get(to)
    if ((!includeOpen && !dest.length) || prior?.missing || dest.length >= 12) continue
    const timing = dayTiming(plan, to),
      span = cutoff(timing) - timing.start
    const dow = weekday(plan.profile.start, to)
    for (const [index, item] of stops.entries()) {
      if (pinned(item) || item.price !== undefined) continue
      const place = getItem(item.id!)
      if (dest.some((s) => venueKey(getItem(s.id!)) === venueKey(place))) continue
      if (
        matches.some(
          (m, i) =>
            plan.profile.wishes?.[i].when &&
            m(place) &&
            !fitsDay(plan.profile, to, plan.profile.wishes[i].when),
        )
      )
        continue
      if (
        seasonalMismatch(place, plan.profile, to, '') ||
        fit(
          visitHours(item.id, dow, plan.profile, false, to),
          timing.start,
          item.duration,
          cutoff(timing),
        ) === undefined
      )
        continue
      if (!span || (prior?.effort ?? 0) + item.duration > span) continue
      const smaller = stops.filter((s) => s !== item)
      const saved = detour(plan, from, smaller, index, item)
      const pressure = src.load - (prior?.load ?? 0)
      for (let at = 0; at <= dest.length; at++) {
        const delta = saved - detour(plan, to, dest, at, item)
        if (
          !src.issues.length &&
          (stops.length < 2 || (delta < 900 && (pressure < 0.34 || src.load < 0.68)))
        )
          continue
        const closed =
          visitHours(item.id, weekday(plan.profile.start, from), plan.profile, false, from)?.length === 0
        const rank = (closed ? 100000 : 0) + delta + pressure * 3500 - Math.abs(to - from) * 60
        options.push({ index, to, at, rank })
      }
    }
  }
  return options.sort((a, b) => b.rank - a.rank)
}

export async function balance(
  plan: Plan,
  includeOpen: boolean,
  evaluate: Evaluate,
  signal: AbortSignal,
  notify: Notify,
  lookup?: Parameters<typeof schedule>[2],
): Promise<Proposal> {
  const days = checkDays(plan)
  const before = new Map<number, Summary>(),
    current = new Map<number, Summary>()
  const get = (p: Plan, n: number) => evaluate(() => schedule(p, n, lookup), signal)
  const record = (n: number, p: Plan, v: Today) => {
    const r = snapshot(p, n, v)
    if (!before.has(n)) before.set(n, r)
    current.set(n, r)
    return r
  }
  let draft = plan
  const notes: string[] = []
  let tick = performance.now()
  async function pause() {
    signal.throwIfAborted()
    if (performance.now() - tick >= 8) {
      await new Promise((r) => setTimeout(r, 0))
      tick = performance.now()
      signal.throwIfAborted()
    }
  }
  for (const [i, n] of days.entries()) {
    await pause()
    notify('Checking day ' + n + ' · ' + (i + 1) + ' of ' + days.length)
    let view = await get(draft, n)
    let row = record(n, draft, view)
    if (!changeable(draft, n) || row.missing) continue
    const order = orderStops(draft, n)
    if (order) {
      const trial = setDay(draft, n, order.stops)
      const trip = await get(trial, n),
        v = snapshot(trial, n, trip)
      if (safe(row, v) && cost(v) + 2 < cost(row)) {
        draft = trial
        view = trip
        row = record(n, trial, trip)
        notes.push('Day ' + n + ' · reordered flexible visits to reduce travel or conflicts.')
      }
    }
    const fix = repairDay(draft, n, view)
    if (
      fix &&
      view.stops.every(
        ({ stop }, i) => stop.time === undefined || stop.time === fix.plan.days[n].stops[i].time,
      )
    ) {
      const trip = await get(fix.plan, n),
        v = snapshot(fix.plan, n, trip)
      if (safe(row, v) && v.issues.length < row.issues.length) {
        draft = fix.plan
        record(n, draft, trip)
        notes.push('Day ' + n + ' · adjusted start times around the fixed visits.')
      }
    }
  }
  const matches = wishMatchers(plan.profile)
  const ranked = days
    .map((n, i) => ({ n, i }))
    .sort((a, b) => cost(current.get(b.n)!) - cost(current.get(a.n)!))
  const used = new Set<number>()
  for (const { n, i } of ranked) {
    await pause()
    if (used.has(n)) continue
    const options = moves(
      draft,
      n,
      days.slice(Math.max(0, i - 3), i + 4).filter((k) => !used.has(k)),
      current,
      includeOpen,
      matches,
    ).filter((o) => !used.has(o.to))
    if (!options.length) continue
    notify('Comparing alternatives for day ' + n)
    const old = current.get(n)!
    let best:
      | { score: number; p: Plan; to: number; fromView: Summary; toView: Summary; label: string }
      | undefined
    const candidates = options.slice(0, days.length > 14 ? 2 : 5)
    for (const { index, to, at } of candidates) {
      await pause()
      const other = current.get(to) ?? record(to, draft, await get(draft, to))
      if (other.missing) continue
      const p = move(draft, n, index, to, at)
      const a = snapshot(p, n, await get(p, n))
      if (!safe(old, a)) continue
      const b = snapshot(p, to, await get(p, to))
      if (!safe(other, b) || b.issues.length) continue
      const score = cost(old) + cost(other) - cost(a) - cost(b)
      if (score <= Math.max(8, best?.score ?? 0)) continue
      const less = old.minutes + other.minutes - a.minutes - b.minutes
      const reason =
        old.issues.length > a.issues.length
          ? 'avoids a conflict'
          : less > 0
            ? 'saves ' + less + ' min of travel'
            : 'leaves more breathing room'
      best = {
        score,
        p,
        to,
        fromView: a,
        toView: b,
        label:
          nameOf(draft.days[n].stops[index]) +
          ' · day ' +
          n +
          ' → day ' +
          to +
          ' at ' +
          clock(b.rows[at].time) +
          ' · ' +
          reason +
          '.',
      }
    }
    if (best) {
      draft = best.p
      notes.push(best.label)
      current.set(n, best.fromView)
      current.set(best.to, best.toView)
      used.add(n)
      used.add(best.to)
    }
  }
  const diff: Difference[] = []
  let remaining = 0
  for (const [day, from] of before) {
    const to = current.get(day)!
    if (to.issues.length) remaining++
    if (from !== to) diff.push({ from, to })
  }
  return {
    plan: diff.length ? draft : undefined,
    diff: diff.sort((a, b) => a.from.day - b.from.day),
    notes,
    checked: days.length,
    remaining,
  }
}
