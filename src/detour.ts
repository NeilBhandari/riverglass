import { blocked, lineToken, station, stationToken, validAvoid, type Avoid } from '../shared/alerts.ts'
import type { Fragment, Intent } from '../shared/edits.ts'
import { isPriority } from '../shared/profile.ts'
import { clock, nameOf, schedule, setDay, validPlan, type Plan, type Connection } from './itinerary.ts'
import { snapshot, type Evaluate, type Notify, type Proposal } from './balance.ts'
import { parseDay, stopNumber } from './editLanguage.ts'
import { amountOfDelay, revise } from './replan.ts'
import { target } from './edits.ts'
import { getItem } from './discovery.ts'
import { outside, findIdeas, dining } from './dayIdeas.ts'
import { profileRequirements } from './venueInfo.ts'
import { conditions, forecastRange, loadForecast } from './forecast.ts'
import { after } from '../shared/stay.ts'
import { fitMissed, readDeferral } from './defer.ts'
import type { RideStep, Walk } from './walkEngine.ts'

export type DetourRequest = {
  kind: 'detour'
  slot?: number
  after?: number
  minutes?: number
  skip?: boolean
  indoor?: boolean
  weather?: boolean
  defer?: number
  nearby?: boolean
  avoid?: Avoid
  service?: string
  keep?: string[]
  error?: string
}
export function choices(rides: RideStep[]) {
  const items = new Map<string, string>()
  for (const r of rides) {
    items.set(lineToken(r.line), r.vehicle === 'train' ? r.line + ' Line' : r.line.split(' · ')[0])
    if (r.vehicle === 'train')
      for (const name of [r.from, r.to]) items.set(stationToken(name), name + ' station')
  }
  return items
}
export function describeAvoid(v: string) {
  if (v === 'doors') return 'CTA-listed rail entrances only'
  if (v.startsWith('station:')) return v.slice(8) + ' station'
  const line = v.slice(5)
  const names: Record<string, string> = {
    P: 'Purple',
    G: 'Green',
    Org: 'Orange',
    Brn: 'Brown',
    Y: 'Yellow',
    Pink: 'Pink',
    Blue: 'Blue',
    Red: 'Red',
  }
  return Object.hasOwn(names, line) ? names[line] + ' Line' : '#' + line
}
const rail = /\b(blue|red|pink|purple|green|brown|orange|yellow)\s+(?:line|train)\b/i
const bus = /(?:#|\b(?:bus|route)\s*#?)([a-z]?\d{1,3}[a-z]?)\b/i
const time =
  /\b(half an? hour|(?:\d+(?:\.\d+)?|an?|one|two|thirty|forty|fifteen|twenty)\s*(?:hours?|hrs?|h|minutes?|mins?|m))\b/i
export function readDetour(
  text: string,
  plan: Plan,
  day: number,
  model?: Fragment[] | Intent,
): DetourRequest | undefined {
  const ops = Array.isArray(model) ? model : model ? [model] : []
  const ai = ops.find((o) => o.action === 'reroute')
  const shelter = ops.find((o) => o.action === 'indoors')
  if (/\b(?:new trip|another trip)\b/i.test(text)) return
  const deferral = readDeferral(text, plan, day, ops)
  if (deferral?.error) return { kind: 'detour', error: deferral.error }
  if (deferral?.main) text = deferral.main
  const transit =
    rail.test(text) || bus.test(text) || /\b(station|elevator|train|subway|cta|bus)\b/i.test(text)
  const weather = /\b(?:rain\w*|weather|storm\w*|snow\w*)\b/i.test(text)
  const indoor = !!shelter || /\b(?:indoor[s]?|inside|out of the (?:rain|cold|heat|snow))\b/i.test(text)
  if (
    !ai &&
    !deferral &&
    !shelter &&
    !/\b(?:re-?route|detour|another way|alternative route|different route|route around)\b/i.test(text) &&
    !(
      transit &&
      /\b(?:avoid|without|closed|shut down|suspended|outage|disrupted|disruption|delays?|delayed|down|not running|out of service)\b/i.test(
        text,
      )
    ) &&
    !(indoor && weather && time.test(text))
  )
    return
  const req: DetourRequest = { kind: 'detour', defer: deferral?.to }
  const fail = (error: string) => ({ ...req, error })
  if (
    indoor &&
    /\b(?:no|do not|don['’]t|never|avoid|without)\b[^.,!?]{0,26}\b(?:indoors?|inside|shelter)\b/i.test(
      text,
    )
  )
    return fail('Please confirm whether to find an indoor alternative or keep the outdoor visit.')
  if (
    /\b(?:don't|don’t|do not|never)\s+(?:re-?route|avoid|change|skip|drop|remove|move|defer)|\b(?:add|replace|reschedule|swap|book me|cancel|unlock)\b|\bmove (?!indoors|inside)/i.test(
      text,
    )
  )
    return fail(
      'Keep the route change separate from other edits. You can include a delay or visits to keep.',
    )
  const date =
    ai?.day ||
    shelter?.day ||
    text.match(/\b(day \d+|tomorrow|yesterday|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i)?.[0]
  if (date && !/^(today|this day)$/i.test(date) && parseDay(date, plan.profile, day) !== day)
    return fail('Open that day before rerouting it.')
  const progress = text.match(/\bafter (?:the )?(stop \d+|\w+ stop)\b/i)?.[1]
  if (progress) {
    req.after = stopNumber(progress, plan.days[day]?.stops.length ?? 0)
    if (!req.after || req.after > (plan.days[day]?.stops.length ?? 0))
      return fail('Which stop did you complete?')
  }
  const quotedDelay = ai?.value || shelter?.value || ops.find((o) => o.action === 'replan')?.value
  const delay = quotedDelay || text.match(time)?.[0]
  if (delay && (quotedDelay || /\b(?:late|delay(?:ed)?|behind|lost|held up)\b/i.test(text))) {
    req.minutes = amountOfDelay(delay)
    if (!req.minutes || req.minutes > 1439 || (text.match(new RegExp(time, 'gi'))?.length ?? 0) > 1)
      return fail('Give one total delay in minutes.')
  }
  req.skip =
    /\b(?:drop|skip|remove)\s+(?:something|a (?:flexible )?(?:stop|visit)|one (?:stop|visit)|an? optional (?:stop|visit))\b/i.test(
      text,
    )
  if (!req.skip && /\b(?:drop|skip|remove)\b/i.test(text))
    return fail('Use “skip a flexible stop if needed” or edit a specific stop separately.')
  req.indoor = indoor
  req.nearby = indoor && /\b(?:nearby|close by|short walk|near us|tired|exhausted)\b/i.test(text)
  req.weather = weather && !indoor && /\b(?:check|consider|forecast|account for|adapt to)\b/i.test(text)
  const keep = [
    ...text.matchAll(
      /\b(?:keep|protect|save|preserve|make)\s+(?:(?:the|our|my|tonight['’]s)\s+)*([^.,;!?]+?)(?=\s+(?:and|but|if|at)\b|[.,;!?]|$)/gi,
    ),
  ].map((m) => m[1])
  req.keep = keep.length ? keep : ops.filter((o) => o.action === 'lock').map((o) => o.target)
  const services = [
    ...new Set([
      ...Array.from(text.matchAll(new RegExp(rail, 'gi')), (m) => lineToken(m[1])),
      ...Array.from(text.matchAll(new RegExp(bus, 'gi')), (m) => 'line:' + m[1].toUpperCase()),
    ]),
  ]
  if (
    !services.length &&
    !ai?.target &&
    /\b(?:avoid|without|around)\s+(?:the\s+)?[\w-]+\s+line\b/i.test(text)
  )
    return fail('I couldn’t match that line. Use its CTA color or bus number.')
  const stop = text.match(
    /\b(?:avoid|around|at|via|without|from)\s+(?:the )?([^.,;!?]{1,45}?)\s+station\b/i,
  )?.[1]
  if (services.length) req.avoid = services
  if (stop) req.service = stop + ' station'
  else if (!services.length && ai?.target) req.service = ai.target
  else if (!services.length && /\bstation\b/i.test(text))
    return fail('Choose the affected station in transit directions under “Find a detour”.')
  if (/\b(?:step[- ]free|wheelchair|accessible entrances?|elevator)\b/i.test(text))
    req.avoid = [...(req.avoid ?? []), 'doors']
  return req
}

const routes = (walk?: Walk) =>
  walk?.rides
    ?.map((r) => (r.vehicle === 'train' ? r.line + ' Line' : r.line.split(' · ')[0]))
    .join(' → ') || 'Walk'
const available = (c?: Connection) => c?.leg?.rides ?? []
const fail = (issue: string): Proposal => ({ issue, notes: [], diff: [], checked: 0, remaining: 0 })

export async function detour(
  plan: Plan,
  day: number,
  request: DetourRequest,
  done: number,
  evaluate: Evaluate,
  signal: AbortSignal,
  notify: Notify,
  lookup?: Parameters<typeof schedule>[2],
): Promise<Proposal> {
  if (request.error) return fail(request.error)
  notify('Checking the remaining connections')
  const get = (p: Plan) => evaluate(() => schedule(p, day, lookup), signal)
  const before = await get(plan)
  if (!before.stops.length || !Number.isInteger(done) || done < 0 || done > before.stops.length)
    return fail('Select a day with visits and confirm your progress.')
  const future = before.connections.slice(done)
  const entries = choices(future.flatMap(available))
  const avoid = [...(request.avoid ?? [])]
  if (request.service) {
    const service = station(request.service.replace(/\s+line$/i, ''))
    const matches = [...entries].filter(
      ([k, v]) =>
        station(v.replace(/\s+Line$/i, '')) === service ||
        station(describeAvoid(k).replace(/\s+Line$/i, '')) === service,
    )
    if (matches.length !== 1)
      return fail('I couldn’t match that service. Choose a line or station in transit directions.')
    avoid.push(matches[0][0])
  }
  const slot = request.slot
  if (slot !== undefined && (slot < done || !available(before.connections[slot]).length))
    return fail('Choose a remaining transit leg.')
  if (
    request.defer !== undefined &&
    (!Number.isSafeInteger(request.defer) || request.defer <= day || request.defer > plan.profile.days!)
  )
    return fail('Choose a later day within this trip.')
  if (!avoid.length && !request.indoor && !request.weather && request.defer && !request.minutes)
    return fail('Tell me the delay or disruption so I can check which visits need moving.')
  if (!avoid.length && !request.indoor && !request.weather && !request.defer) {
    const first = future.flatMap(available)[0]
    if (!first)
      return fail(
        'There are no upcoming CTA rides on this day. Check your progress or choose another day.',
      )
    avoid.push(lineToken(first.line))
  }
  if (avoid.length && (!validAvoid(avoid) || avoid.some((k) => k !== 'doors' && !entries.has(k))))
    return fail(
      'That line or station isn’t on the remaining route. Check the selected day and your progress.',
    )
  const mins = request.minutes ?? 0
  if (!Number.isInteger(mins) || mins < 0 || mins >= 1440)
    return fail('Use a delay of less than one day.')
  const fixed = new Set<number>()
  for (const raw of request.keep ?? []) {
    const ref = raw.replace(/\s+(?:reservations?|bookings?|appointments?|tickets?)$/i, '')
    const match = target(before, ref, day)
    let i =
      typeof match === 'number' && (!/^dinner$/i.test(ref) || before.stops[match].time >= 1020)
        ? match
        : undefined
    if (typeof i !== 'number' && /\b(?:dinner|reservation|appointment|booking|tickets?)\b/i.test(raw)) {
      const candidates = before.stops.flatMap((s, j) =>
        j >= done &&
        (s.stop.locked || s.stop.time !== undefined) &&
        (!/dinner/i.test(raw) ||
          (s.time >= 1020 && (s.stop.id ? dining(getItem(s.stop.id)) : /dinner/i.test(nameOf(s.stop)))))
          ? [j]
          : [],
      )
      if (candidates.length === 1) i = candidates[0]
    }
    if (typeof i !== 'number' || i < done)
      return fail('Which visit should I keep? Use “keep stop 3” with the route request.')
    fixed.add(i)
  }
  const notes: string[] = []
  const stops = before.stops.map(({ stop, time }, i) =>
    fixed.has(i)
      ? { ...stop, time, locked: true }
      : i < done && stop.time === undefined
        ? { ...stop, time }
        : stop,
  )
  const flexible = (i: number) =>
    i >= done &&
    !!stops[i].id &&
    !stops[i].locked &&
    stops[i].time === undefined &&
    stops[i].price === undefined &&
    !stops[i].waitAfter
  let swapped = -1
  if (request.indoor || request.weather) {
    const date =
      plan.profile.start && plan.profile.start !== 'Flexible' ? after(plan.profile.start, day - 1) : ''
    let hours: import('./forecast.ts').Hour[] | undefined
    if (request.weather) {
      if (!forecastRange(date))
        return fail(
          'A forecast isn’t available for that day. Try requesting an indoor alternative instead.',
        )
      notify('Checking the Chicago hourly forecast')
      try {
        hours = (await loadForecast()).hours.filter((h) => h.date === date)
      } catch {
        return fail('Forecast unavailable. Try an indoor swap without a forecast.')
      }
      signal.throwIfAborted()
      if (!hours.length)
        return fail('The hourly forecast doesn’t cover your day yet. Try an indoor alternative instead.')
    }
    const i = stops.findIndex(
      (s, i) =>
        flexible(i) &&
        outside(getItem(s.id!)) &&
        (!hours || conditions(hours, before.stops[i].time + mins, s.duration).hour?.risk),
    )
    if (i >= 0) {
      notify('Checking indoor alternatives')
      const [best] = await findIdeas(
        plan,
        day,
        before,
        [{ index: i, time: before.stops[i].time + mins, duration: stops[i].duration }],
        signal,
        request.nearby ? 1000 : undefined,
      )
      if (!best) return fail('I couldn’t verify an indoor replacement. Your plan is unchanged.')
      notes.push(
        'Indoor alternative · ' + nameOf(stops[i]) + ' → ' + getItem(best.id).name + '. ' + best.detail,
      )
      stops[i] = { id: best.id, duration: stops[i].duration }
      swapped = i
    } else if (request.indoor) return fail('No flexible outdoor visit remains to swap.')
    else
      notes.push(
        'No forecast risk identified for a flexible outdoor visit. Check coverage before leaving.',
      )
  }
  const base = plan.days[day]
  const options = [-1]
  if ((request.skip || request.defer) && slot === undefined && stops.length > 1) {
    // Try the uncut day first. Bound further timetable searches on phones.
    options.push(
      ...stops
        .map((_, i) => i)
        .filter(
          (i) =>
            i !== swapped &&
            flexible(i) &&
            (request.defer || ((i > 0 || before.start) && (i < stops.length - 1 || before.end))),
        )
        .sort((a, b) => stops[b].duration - stops[a].duration)
        .slice(0, 3),
    )
  }
  let reason = 'No different route fits these constraints.'
  for (const skip of options) {
    signal.throwIfAborted()
    const draft = setDay(
      plan,
      day,
      stops.filter((_, i) => i !== skip),
    )
    const modes = { ...base.modes },
      detours = { ...base.detours }
    const layout = schedule(draft, day, () => undefined)
    const affected = new Set<string>()
    for (const [i, c] of layout.connections.entries()) {
      if (!c || i < done || !avoid.length || (slot !== undefined && i !== slot)) continue
      const old = before.connections.find((o) => o?.key === c.key)
      const transit =
        !!available(old).length || isPriority(c.mode) || ['train', 'access', 'bus'].includes(c.mode)
      if (
        !transit ||
        (old &&
          !available(old).some((r) => blocked(avoid, r)) &&
          !avoid.includes('doors') &&
          slot === undefined &&
          !mins)
      )
        continue
      const constraints = [
        ...new Set([...(detours[c.key] ?? []), ...avoid, ...(old?.mode === 'access' ? ['doors'] : [])]),
      ].sort()
      if (!validAvoid(constraints))
        return fail('Clear a previous detour before adding more restrictions.')
      modes[c.key] = isPriority(c.mode) ? c.mode : (plan.profile.routeBy ?? 'fastest')
      detours[c.key] = constraints
      affected.add(c.key)
    }
    draft.days[day] = { ...draft.days[day], modes, detours }
    notify(skip < 0 ? 'Checking departures and arrival times' : 'Trying one fewer flexible visit')
    const baseline = await get(draft)
    const result = await evaluate(
      () => revise(draft, day, baseline, done, { kind: 'recover', minutes: mins }, [], lookup),
      signal,
    )
    if (!result.plan || !validPlan(result.plan)) {
      reason = result.view?.missing
        ? 'No matching route was found. Try another line or station, or review your walking limit.'
        : (result.issues[0] ?? reason)
      continue
    }
    const final = await get(result.plan)
    const rest = final.connections.slice(done)
    if (
      final.missing ||
      final.late ||
      final.conflict ||
      final.stops.slice(done).some((s) => s.warnings.length)
    ) {
      reason = 'The alternative doesn’t fit the remaining visits or opening hours.'
      continue
    }
    if (
      rest.some(
        (c) =>
          c &&
          (slot === undefined || affected.has(c.key)) &&
          available(c).some((r) => blocked(avoid, r)),
      )
    ) {
      reason = 'A later connection still needs the affected service.'
      continue
    }
    if (
      rest.some(
        (c) =>
          c &&
          (((plan.profile.maxWalk !== undefined || plan.profile.walking === 'Short walks') &&
            (c.leg?.walkMinutes ?? (c.mode === 'walk' ? c.leg?.minutes : 0) ?? 0) >
              (plan.profile.maxWalk ?? 10)) ||
            (profileRequirements(plan.profile).access && c.leg?.steps)),
      )
    ) {
      reason = 'No route fits the walking or access limits.'
      continue
    }
    if (!affected.size && skip < 0 && swapped === -1 && !mins) return fail(notes[0] ?? reason)
    const changes = [...notes]
    if (avoid.length)
      changes.unshift(
        avoid
          .map((k) =>
            k === 'doors' ? describeAvoid(k) : 'Avoid ' + (entries.get(k) ?? describeAvoid(k)),
          )
          .join(' · '),
      )
    const displaced = before.stops.filter((_, i) => i === skip || i === swapped).map((s) => s.stop)
    let nextPlan = result.plan
    let later: Proposal['later']
    const more: Proposal['diff'] = []
    if (request.defer && displaced.length) {
      notify('Checking missed visits against day ' + request.defer)
      const fit = await fitMissed(result.plan, request.defer, displaced, evaluate, signal, lookup)
      if (!fit) {
        reason =
          'I couldn’t fit the missed visits into day ' +
          request.defer +
          ' around existing plans. Try another day. Both days are unchanged.'
        if (skip < 0) return fail(reason)
        continue
      }
      nextPlan = fit.plan
      const destinationSlot = fit.view.connections.findIndex((c) => !!c?.leg?.points.length)
      if (destinationSlot >= 0) later = { view: fit.view, slot: destinationSlot, day: request.defer }
      more.push(fit.diff)
      changes.push(
        'Move ' +
          displaced.map((s) => nameOf(s)).join(' and ') +
          ' to day ' +
          request.defer +
          '. Keep the existing appointments and stays.',
      )
      const extra = fit.diff.to.minutes - fit.diff.from.minutes
      changes.push(
        'Day ' +
          request.defer +
          ' · ' +
          (extra > 0 ? '+' : '') +
          extra +
          ' min travel · finish at ' +
          clock(fit.diff.to.finish) +
          '.',
      )
    } else if (request.defer)
      changes.push('Everything still fits. Day ' + request.defer + ' stays as planned.')
    else if (skip >= 0) changes.push('Skip ' + nameOf(stops[skip]) + ' to make the day fit.')
    for (const c of rest) {
      if (!c || !c.leg) continue
      const old = before.connections.find((o) => o?.key === c.key)
      if (!affected.has(c.key) && old && old.departure === c.departure) continue
      const prior = old?.leg ? ' (was ' + clock(old.departure + old.leg.minutes) + ')' : ''
      changes.push(
        'To ' +
          nameOf({ id: c.to }) +
          ' · ' +
          routes(c.leg) +
          ' · arrive ' +
          clock(c.departure + c.leg.minutes) +
          prior +
          '.',
      )
    }
    changes.push(...result.changes)
    const to = snapshot(result.plan, day, final)
    const first = final.connections.findIndex(
      (c, i) => i >= done && !!c?.leg?.points.length && (affected.has(c.key) || !affected.size),
    )
    return {
      preview: first >= 0 ? { view: final, slot: first } : undefined,
      later,
      plan: nextPlan,
      notes: changes,
      diff: [{ from: snapshot(plan, day, before), to }, ...more],
      checked: 1 + more.length,
      remaining: Number(!!to.issues.length) + more.filter((m) => m.to.issues.length).length,
    }
  }
  return fail(reason)
}
