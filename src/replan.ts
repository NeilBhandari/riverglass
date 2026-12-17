import { nameOf, schedule, setDay, type Plan } from './itinerary.ts'
import { clock, fit, visitHours, weekday } from './hours.ts'
import { fact } from './theme.ts'
import { cutoff, validTiming, timingFor } from '../shared/timing.ts'
import type { Today } from './tripCheck.ts'
import { getItem, distance } from './discovery.ts'
import { findIdeas, outside } from './dayIdeas.ts'
import { nearbyOptions } from './suggestions.ts'
import { citywide } from './cityData.ts'
import { parseDuration, parseDay, stopNumber } from './editLanguage.ts'
import type { Intent } from '../shared/edits.ts'

export type Change = 'delay' | 'skip' | 'less' | 'indoor' | 'nearby'
export type Adjustment = {
  kind: Change
  minutes?: number
  after?: number
  provider?: string
  prompt?: string
}
export const titles = {
  delay: 'Running late',
  skip: 'Skip next stop',
  less: 'Walk less',
  indoor: 'Move indoors',
  nearby: 'Find a nearby swap',
}
export type Substitution = { index: number; id: string; detail: string }
export function amountOfDelay(raw: string) {
  return parseDuration(
    raw
      .toLowerCase()
      .replace(/^half an? hour$/, '30 minutes')
      .replace(/^an? hour$/, '1 hour'),
  )
}
export function readAdjustment(
  text: string,
  plan: Plan,
  day: number,
  intent?: Intent,
): Adjustment | undefined {
  if (
    /\b(?:don['’]t|never|do not|not running|not late|new trip|another trip|every day|all days)\b/i.test(
      text,
    )
  )
    return
  const ai = intent?.action === 'replan' ? intent : undefined
  const date =
    ai?.day ||
    text.match(/\b(?:day \d+|tomorrow|yesterday|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i)?.[0]
  if (date && parseDay(date, plan.profile, day) !== day) return
  const target = ai?.target || text.match(/\bafter (?:the )?(stop \d+|\w+ stop)\b/i)?.[1]
  const after = target ? stopNumber(target, plan.days[day]?.stops.length ?? 0) : undefined
  if (target && (!after || after > (plan.days[day]?.stops.length ?? 0))) return
  const raw =
    ai?.value ||
    text.match(
      /\b(?:half an? hour|(?:\d+(?:\.\d+)?|an?|one|two|thirty|forty|fifteen|twenty)\s*(?:hours?|hrs?|h|minutes?|mins?|m))\b/i,
    )?.[0]
  if ((ai || /\b(?:late|delay(?:ed)?|behind|lost time|held up)\b/i.test(text)) && raw) {
    const minutes = amountOfDelay(raw)
    if (minutes) return { kind: 'delay', minutes, after }
  }
  if (/\b(?:running late|behind schedule|delayed)\b/i.test(text)) return { kind: 'delay', after }
  if (
    /\b(?:walk less|less walking|reduce (?:our |the |my )?walking|shorter walks?)\b/i.test(text) &&
    /\b(?:rest|remaining|today|now|tired|from here)\b/i.test(text)
  )
    return { kind: 'less', after }
  if (
    /\b(?:indoor|indoors|inside)\b/i.test(text) &&
    /\b(?:rain\w*|outdoor\w*|weather|rest of|remaining)\b/i.test(text)
  )
    return { kind: 'indoor', after }
  if (
    /\b(?:already (?:been|visited|saw|done)|replace|swap)\b/i.test(text) &&
    /\bnearby\b/i.test(text) &&
    /\b(?:next|already|instead)\b/i.test(text)
  )
    return { kind: 'nearby', after }
  if (/\bskip (?:our |my |the )?next (?:stop|visit|place)\b/i.test(text)) return { kind: 'skip', after }
  if (ai) return { kind: 'delay', after }
}
export async function replacements(
  plan: Plan,
  day: number,
  today: Today,
  done: number,
  kind: Change,
  signal: AbortSignal,
) {
  const result: Substitution[] = []
  let current = plan
  for (let i = done; i < today.stops.length && !signal.aborted; i++) {
    const { stop, time } = today.stops[i]
    if (kind === 'nearby') {
      if (!stop.id || stop.locked) break
      const choices = await nearbyOptions(signal, current, day, i, time)
      const anchor = getItem(stop.id)
      for (const c of choices ?? [])
        if (distance(anchor.point, getItem(c.id).point) <= 3000)
          result.push({ index: i, id: c.id, detail: c.detail })
      break
    }
    if (kind !== 'indoor' || !stop.id || stop.locked || !outside(getItem(stop.id))) continue
    const [best] = await findIdeas(
      current,
      day,
      today,
      [{ index: i, time, duration: stop.duration }],
      signal,
    )
    if (best) {
      result.push({ index: i, id: best.id, detail: best.detail })
      const stops = [...current.days[day].stops]
      stops[i] = { id: best.id, duration: stop.duration }
      current = setDay(current, day, stops)
    }
  }
  return result
}
export type Revision = { plan?: Plan; view?: Today; changes: string[]; issues: string[]; note?: string }
export function revise(
  plan: Plan,
  day: number,
  before: Today,
  done: number,
  change: Adjustment | { kind: 'recover'; minutes?: number; prompt?: string },
  swaps: Substitution[] = [],
  lookup?: Parameters<typeof schedule>[2],
): Revision {
  const fail = (message: string): Revision => ({ changes: [], issues: [message] })
  const original = before.stops
  if (!Number.isInteger(done) || done < 0 || done > original.length || !original.length)
    return fail('Choose a scheduled stop to begin.')
  const { kind, minutes } = change
  // A question about a booking should evaluate existing timed visits at their
  // original times, even when the traveler hasn't marked the reservation yet.
  const checkAppointments =
    kind === 'delay' &&
    /\b(?:reservations?|bookings?|appointments?|tickets?|booked|reserved)\b/i.test(change.prompt ?? '')
  const fixed = (s: (typeof original)[number]['stop']) =>
    s.locked || ((kind === 'recover' || checkAppointments) && s.time !== undefined)
  let stops = original.map((s) => s.stop)
  let indices = original.map((_, i) => i)
  let timing = before.timing
  const changes: string[] = []
  const issues: string[] = []
  let note = ''
  if (kind === 'delay' || (kind === 'recover' && minutes)) {
    if (!minutes || !Number.isInteger(minutes) || minutes < 1 || minutes > 1439)
      return fail('Enter a delay in minutes.')
    if (done) {
      const prev = stops[done - 1]
      stops[done - 1] = { ...prev, waitAfter: (prev.waitAfter ?? 0) + minutes }
      changes.push('Leave ' + nameOf(prev) + ' ' + minutes + ' min later')
    } else {
      timing = { ...timing, start: timing.start + minutes }
      // Travel constraints can trim the actual finish and available flex.
      const base = plan.days[day].timing ?? plan.profile.timing
      if (plan.profile.travel)
        timing = { ...(base ?? timingFor(plan.profile.pace)), start: timing.start }
      if (!validTiming(timing))
        return fail('Less than an hour remains. Extend the day or move a visit first.')
      changes.push('Start at ' + clock(timing.start) + ' · ' + minutes + ' min later')
    }
  } else if (kind === 'skip') {
    if (!stops[done] || stops[done].locked) return fail('This visit is locked or the day is complete.')
    changes.push('Skip ' + nameOf(stops[done]))
    indices.splice(done, 1)
    stops.splice(done, 1)
  } else if (kind === 'nearby' || kind === 'indoor') {
    if (!swaps.length)
      return fail('No suitable swap found for the remaining unlocked visits. Try another stop.')
    for (const { id, index } of swaps) {
      const stop = stops[index]
      if (!stop || stop.locked || index < done)
        return fail('A completed or locked visit cannot be replaced.')
      changes.push(nameOf(stop) + ' → ' + getItem(id).name)
      stops[index] = { id, duration: stop.duration, time: stop.time }
    }
    if (kind === 'indoor') {
      const left = stops.slice(done).filter((s) => s.id && outside(getItem(s.id)))
      if (left.length)
        note = left.length + ' outdoor visit(s) still need checking. Locked visits stay in place.'
    }
  }
  const current = plan.days[day]
  const modes = { ...current.modes }
  let draft = setDay(plan, day, stops)
  draft.days[day] = { ...draft.days[day], ...(timing !== before.timing ? { timing } : {}), modes }
  if (kind === 'less') {
    if (!citywide?.routing.bus) return fail('The citywide map is needed to compare transit options.')
    const pairs = before.connections
      .slice(done)
      .filter((c) => c?.leg && (c.leg.walkMinutes ?? (c.mode === 'walk' ? c.leg.minutes : 0)) > 0)
    for (const c of pairs) if (c) modes[c.key] = 'least'
    const test = schedule(draft, day, lookup)
    let changed = false
    for (const c of pairs)
      if (c) {
        const next = test.connections.find((n) => n?.key === c.key)?.leg
        if (next && (next.walkMinutes ?? Infinity) < (c.leg?.walkMinutes ?? c.leg!.minutes)) {
          changed = true
          continue
        }
        if (current.modes?.[c.key]) modes[c.key] = current.modes[c.key]
        else delete modes[c.key]
      }
    if (!changed)
      return fail('I couldn’t find a shorter walk for the remaining legs. Try a nearby swap.')
  }
  // Calculate departures in order. Recompute downstream transit at its new departure, not at the old time.
  const dow = weekday(plan.profile.start, day)
  const calculate = (compact: boolean) => {
    const proposed = [...stops]
    const view = schedule(draft, day, lookup, (i, ready, at) => {
      const s = stops[i]
      const old = original[indices[i]]
      if (fixed(s)) return
      let target = old.time
      if (i >= done) {
        const open = visitHours(s.id, dow, plan.profile, false, day)
        const floor = Math.max(ready, s.id ? (fact({ id: s.id })?.earliest ?? 0) : 0)
        const ideal = compact ? floor : Math.max(floor, target)
        target =
          fit(open, ideal, s.duration, cutoff(before.timing)) ?? fit(open, floor, s.duration) ?? floor
      }
      if (at !== target) proposed[i] = { ...s, time: target }
      return target
    })
    return { view, proposed }
  }
  const misses = (view: Today) =>
    view.late ||
    view.stops.some(
      (s, i) =>
        i >= done &&
        (s.outside ||
          s.warnings.includes('Too close to the previous stop') ||
          s.warnings.includes('Before your day starts')),
    )
  let result = calculate(false)
  if (misses(result.view)) {
    const tighter = calculate(true)
    if (!misses(tighter.view) && !tighter.view.missing) result = tighter
  }
  const { view, proposed } = result
  if (kind === 'less') {
    if (view.walkingMinutes >= before.walkingMinutes)
      return fail('This change would not reduce your total walking.')
    changes.push(before.walkingMinutes - view.walkingMinutes + ' min less walking via CTA')
  }
  for (const [i, s] of view.stops.entries()) {
    if (i < done) continue
    const old = original[indices[i]]
    if (s.time !== old.time)
      changes.push(nameOf(s.stop) + ' · ' + clock(old.time) + ' → ' + clock(s.time))
    if (fixed(s.stop)) {
      const prev = view.stops[i - 1]
      const arrival =
        (prev ? prev.time + prev.stop.duration + (prev.stop.waitAfter ?? 0) : view.timing.start) +
        (s.leg?.minutes ?? 0)
      const slack = s.time - arrival
      changes.push(
        nameOf(s.stop) +
          (s.stop.locked ? ' · locked at ' : ' · scheduled for ') +
          clock(s.time) +
          (!s.leg && (prev || view.start)
            ? ' · Check travel'
            : ' · ' + (slack < 0 ? -slack + ' min late' : slack + ' min to spare')),
      )
    }
    if (s.warnings.length) issues.push(nameOf(s.stop) + ' · ' + s.warnings.join(', '))
  }
  if (view.missing) issues.push('A travel time is missing. Check the route before changing this day.')
  if (view.late || view.conflict) issues.push('The new finish exceeds your time window.')
  if (proposed.some((s) => (s.time ?? 0) >= 1440 || (s.waitAfter ?? 0) >= 1440))
    issues.push('This change would run into tomorrow.')
  if (issues.length) return { view, changes, issues, note }
  draft.days[day].stops = proposed
  if (plan.memory?.day === day) {
    const index = indices.indexOf(plan.memory.index)
    if (index >= 0 && proposed[index].id === original[indices[index]].stop.id)
      draft.memory = { day, index }
    else delete draft.memory
  }
  return { plan: draft, view, changes, issues, note }
}
