import { splitEdits, type Fragment, type Intent, editLimit } from '../shared/edits.ts'
import { readAdjustment, revise, type Adjustment } from './replan.ts'
import { localIntent, parseDay } from './editLanguage.ts'
import { runEdits, type Operation } from './requests.ts'
import { target } from './edits.ts'
import {
  schedule,
  setDay,
  clock,
  nameOf,
  validPlan,
  type Plan,
  wishMatchers,
  timeFor,
} from './itinerary.ts'
import { distance, getItem } from './discovery.ts'
import { family, typeOf, sectionOf, fold } from './guide.ts'
import { routedIds } from './pedestrian.ts'
import { extraPlaces } from './cityData.ts'
import { eligible, seasonalMismatch, themeMatcher } from './theme.ts'
import { venueKey } from './venueInfo.ts'
import { weekday } from './hours.ts'
import { repairDay, conflictCount } from './suggestions.ts'
import { snapshot, type Evaluate, type Notify, type Proposal, type Difference } from './balance.ts'
import { readDetour, type DetourRequest } from './detour.ts'

export type RequestPlan =
  | { kind: 'balance' }
  | DetourRequest
  | { kind: 'coordinate'; delay: Adjustment; actions: Intent[]; error?: string }
export function readCoordination(
  text: string,
  plan: Plan,
  day: number,
  model?: Fragment[] | Intent,
): RequestPlan | undefined {
  const reroute = readDetour(text, plan, day, model)
  if (reroute) return reroute
  if (/\b(?:don['’]t|do not|never|except|new trip|another trip)\b/i.test(text)) return
  const pieces = Array.isArray(model) ? model.map((m) => m.quote) : splitEdits(text)
  const auto =
    /^(?:(?:please|can you|could you|help me)\s+)*(?:optimi[sz]e|balance|rebalance|spread out|reorganize|smooth out|improve|fix|rearrange)\s+(?:my |the |our |this |all |whole |entire |full )*(?:trip|days|itinerary|schedule|visits|plan)(?: across (?:the |all )?days)?[.?!]*$/i.test(
      text.trim(),
    )
  if (
    pieces.length === 1 &&
    (auto ||
      (model &&
        !Array.isArray(model) &&
        model.action === 'optimize' &&
        !/\b(?:day \d+|stop \d+|only|keep|without|leave)\b/i.test(text)))
  )
    return { kind: 'balance' }
  if (pieces.length < 2 || pieces.length > editLimit) return
  let delay: Adjustment | undefined
  const actions: Intent[] = []
  let error = ''
  for (const [i, s] of pieces.entries()) {
    const ai = Array.isArray(model) ? model[i] : undefined
    const adj = readAdjustment(s, plan, day, ai?.action === 'replan' ? ai : undefined)
    if (adj?.kind === 'delay') {
      if (delay) error = 'I found two delays. Give me one total delay for the selected day.'
      delay = adj
      continue
    }
    const spoken = s
      .replace(/\btonight['’]s\s+/i, '')
      .replace(/\s+tomorrow[.?!]*$/i, (match) =>
        !/\b(?:move|shift|reschedule|push|transfer)\b/i.test(s) ||
        /\b(?:to|for|until)\s+tomorrow/i.test(s)
          ? match
          : ' to tomorrow',
      )
    const op = localIntent(spoken) ?? ai
    if (!op || !['move', 'lock', 'add', 'replace', 'remove', 'duration'].includes(op.action))
      error = 'I couldn’t verify every instruction. Try a delay, a visit to move and a stop to keep.'
    else actions.push(op)
  }
  if (!delay) return
  if (!delay.minutes)
    error = 'How many minutes are you running late? Include the delay with your other changes.'
  return { kind: 'coordinate', delay, actions, error }
}

const near = /\b(?:nearby|near me|close by|around here|near here)\b/i
async function nearby(plan: Plan, n: number, done: number, query: string, signal: AbortSignal) {
  const stops = plan.days[n].stops
  const anchor = stops[done - 1]?.id ?? stops[done]?.id
  if (!anchor) return []
  const focus = getItem(anchor),
    p = plan.profile
  const withKids = /\b(kids?|children|family|son|daughter|teenagers?|toddlers?)\b/i.test(query)
  const words = query
    .replace(near, '')
    .replace(
      /\b(kid-friendly|a|an|some|for|the|my|our|kids?|children|family|son|daughter|something|place|activity|us|fun|to do)\b/gi,
      ' ',
    )
    .trim()
  const match = themeMatcher({ theme: words })
  const interests = wishMatchers(p)
  const skip = new Set(
    Object.values(plan.days).flatMap((d) =>
      d.stops.filter((s) => s.id).map((s) => venueKey(getItem(s.id!))),
    ),
  )
  const dow = weekday(p.start, n)
  const best: { id: string; meters: number; score: number }[] = []
  let start = performance.now()
  for (const id of new Set([...routedIds, ...extraPlaces.keys()])) {
    if (performance.now() - start > 6) {
      await new Promise((r) => setTimeout(r, 0))
      signal.throwIfAborted()
      start = performance.now()
    }
    const item = getItem(id)
    if (!item?.place || !sectionOf(item) || item.kind === 'hotel') continue
    const meters = Math.round(distance(focus.point, item.point))
    if (meters > 2500 || skip.has(venueKey(item))) continue
    const kind = typeOf(item)
    const familyFit =
      family.has(kind) ||
      ['park', 'playground', 'library', 'children_museum', 'nature_center'].includes(kind) ||
      /children|playground|discovery center/i.test(item.name)
    if (withKids && !familyFit) continue
    if (!eligible(item, p, dow) || seasonalMismatch(item, p, n, query)) continue
    const avoid = fold(p.avoid ?? '')
    if (avoid && (avoid.includes(fold(item.name)) || avoid.includes(fold(kind)))) continue
    const rating = words ? match(item) : 0
    if (words && !rating && !fold(item.name).includes(fold(words)) && !fold(kind).includes(fold(words)))
      continue
    const score = meters - Math.min(5, rating) * 125 - (interests.some((f) => f(item)) ? 320 : 0)
    best.push({ id, meters, score })
    best.sort((a, b) => a.score - b.score)
    best.length = Math.min(5, best.length)
  }
  return best
}

export async function coordinate(
  plan: Plan,
  day: number,
  request: Extract<RequestPlan, { kind: 'coordinate' }>,
  done: number,
  evaluate: Evaluate,
  signal: AbortSignal,
  notify: Notify,
): Promise<Proposal> {
  const fail = (issue: string): Proposal => ({ issue, notes: [], diff: [], checked: 0, remaining: 0 })
  if (request.error) return fail(request.error)
  const { delay, actions } = request
  if (!actions.length || !delay.minutes) return fail('Include a delay and the changes you want to make.')
  const view = await evaluate(() => schedule(plan, day), signal)
  if (!view.stops.length || done < 0 || done > view.stops.length)
    return fail('Select a planned day and the last stop you completed.')
  const source = view.stops.map(({ stop, time }, i) =>
    i < done && stop.time === undefined ? { ...stop, time } : stop,
  )
  const notes: string[] = []
  const regular: Operation[] = []
  const affected = new Set([day])
  let extra = ''
  for (const action of actions) {
    const intent = { ...action }
    if (
      intent.day &&
      !/^(?:today|this day)$/i.test(intent.day) &&
      parseDay(intent.day, plan.profile, day) !== day
    )
      return fail('Start from the selected day. Use a destination day for visits you want to move.')
    intent.day = ''
    if (intent.action === 'add' && near.test(intent.value)) {
      if (extra || intent.time) return fail('Give me one flexible nearby visit at a time.')
      extra = intent.value
      continue
    }
    if (intent.action !== 'add') {
      const match = target(view, intent.target, day)
      if (typeof match !== 'number')
        return fail(match.message + ' Use a stop number so I can keep all changes together.')
      if (match < done)
        return fail('A requested change affects a completed visit. Adjust your progress first.')
      intent.target = 'stop ' + (match + 1)
      if (intent.action === 'lock') {
        const time = view.stops[match].time
        source[match] = { ...source[match], time, locked: true }
        notes.push('Keep ' + nameOf(source[match]) + ' at ' + clock(time) + '.')
        continue
      }
    }
    if (intent.action === 'move' && intent.to) {
      const dest = /^(tomorrow|next day)$/i.test(intent.to)
        ? day + 1
        : parseDay(intent.to, plan.profile, day)
      if (!dest || dest <= day || dest > plan.profile.days!)
        return fail('Choose a later day within this trip.')
      const index = target(view, intent.target, day)
      if (typeof index === 'number')
        notes.push('Move ' + nameOf(source[index]) + ' from day ' + day + ' to day ' + dest + '.')
      intent.to = 'day ' + dest
    }
    regular.push({ intent })
  }
  let base = setDay(plan, day, source)
  if (regular.length) {
    notify('Checking requested moves')
    const result = await evaluate(() => runEdits({ source: base, day }, regular), signal)
    if (result.kind !== 'preview')
      return fail(result.message + ' Specify the stop number or place name.')
    base = result.plan
    for (const n of result.affected) affected.add(n)
    for (const s of result.steps ?? [result])
      if (s.title !== 'Move stop' || s.before !== s.after)
        notes.push(s.title + ' · ' + s.before + ' → ' + s.after)
  }
  if (source.slice(0, done).some((s, i) => base.days[day].stops[i] !== s))
    return fail('This would change a completed stop.')
  if (!base.days[day]?.stops.length)
    return fail('The delay would leave this day empty. Move the visit separately.')
  const candidates = extra ? await nearby(base, day, done, extra, signal) : [undefined]
  if (!candidates.length)
    return fail('I couldn’t match a nearby place to that request within 2.5 km. Try another category.')
  const diff: Difference[] = []
  for (const n of affected) {
    if (n === day) continue
    notify('Verifying connections on day ' + n)
    const old = await evaluate(() => schedule(plan, n), signal)
    let changed = await evaluate(() => schedule(base, n), signal)
    const fix = repairDay(base, n, changed)
    if (
      fix &&
      changed.stops.every(
        ({ stop }, i) => stop.time === undefined || fix.plan.days[n].stops[i].time === stop.time,
      )
    ) {
      base = fix.plan
      changed = await evaluate(() => schedule(base, n), signal)
    }
    if (changed.missing || conflictCount(changed))
      return fail(
        'That move won’t fit day ' +
          n +
          ' with the available travel times and hours. Try a different day.',
      )
    diff.push({ from: snapshot(plan, n, old), to: snapshot(base, n, changed) })
  }
  let reason = ''
  for (const option of candidates) {
    signal.throwIfAborted()
    const list = base.days[day].stops.slice()
    if (option) list.splice(done, 0, { id: option.id, duration: timeFor(getItem(option.id)) })
    const targetPlan = setDay(base, day, list)
    notify('Rechecking departures and bookings')
    const result = await evaluate(
      () => revise(targetPlan, day, schedule(targetPlan, day), done, delay),
      signal,
    )
    if (!result.plan || !result.view || !validPlan(result.plan)) {
      reason = result.issues[0] ?? 'The revised schedule is too tight.'
      continue
    }
    if (option)
      notes.push(
        'Add ' +
          getItem(option.id).name +
          ' next · ' +
          option.meters +
          ' m straight-line distance. Check entry rules.',
      )
    notes.push(...result.changes)
    diff.unshift({ from: snapshot(plan, day, view), to: snapshot(result.plan, day, result.view) })
    return {
      plan: result.plan,
      diff,
      notes,
      checked: diff.length,
      remaining: diff.filter((d) => d.to.issues.length).length,
    }
  }
  return fail(
    (extra ? 'No nearby option fit. ' : '') +
      reason +
      ' Try a shorter visit or a different destination day.',
  )
}
