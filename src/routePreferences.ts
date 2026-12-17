import type { Trip } from '../shared/profile.ts'
import type { Plan } from './itinerary.ts'
import type { Preview } from './edits.ts'

export const ranks = {
  fastest: 'Fastest CTA',
  cheapest: 'Lowest fare',
  fewest: 'Fewest transfers',
  least: 'Least walking',
}
export type Routing = Pick<Trip, 'routeBy' | 'maxWalk' | 'noDrive' | 'access'>

export function readRouting(input: string): Routing {
  const s = input.toLowerCase()
  const change: Routing = {}
  if (
    /\b(?:step[ -]free|accessible (?:stations?|routes?)|avoid stairs|no stairs|wheelchair access)\b/.test(
      s,
    )
  )
    change.access = 'Step-free'
  if (
    /\b(?:avoid|skip|without|no|never|don['’]?t (?:want to |want a |have a )?|do not (?:want to )?)\s*(?:(?:a|the|using a|taking a) )?(?:driv(?:e|ing)|cars?|taxis?|rideshares?)\b|\b(?:car[- ]free|(?:public transit|cta) only)\b/.test(
      s,
    )
  )
    change.noDrive = true
  else if (/\b(?:allow|include|resume) (?:driving|cars?)\b/.test(s)) change.noDrive = false
  const cap = s.match(
    /\b(?:walk(?:s|ing)? (?:for )?(?:under|up to|below|to|at most|no more than|less than|a maximum of)|(?:limit|cap) (?:my |our )?walk(?:s|ing)? (?:at|to)) (\d{1,3})\s*min(?:ute)?s?\b|\b(?:no more than|at most|under|max(?:imum)?(?: of)?) (\d{1,3})[ -]*min(?:ute)?s? (?:of )?walk(?:s|ing)?\b/,
  )
  if (cap && Number(cap[1] ?? cap[2]) >= 1 && Number(cap[1] ?? cap[2]) <= 180)
    change.maxWalk = Number(cap[1] ?? cap[2])
  if (/\b(?:fewest|fewer|minimal|minimi[sz]e|least) (?:transfers|changes|connections)\b/.test(s))
    change.routeBy = 'fewest'
  else if (/\b(?:least|less|minimi[sz]e|minimal|as little) walking\b/.test(s)) change.routeBy = 'least'
  else if (
    /\b(?:cheapest|lowest|fastest|quickest) (?:public )?(?:cta|transit|fare|route|transport|bus|train)/.test(
      s,
    )
  )
    change.routeBy = /cheapest|lowest/.test(s) ? 'cheapest' : 'fastest'
  else if (/\b(?:bus(?:es)? (?:and|with|\+) trains?|trains? (?:and|with|\+) bus(?:es)?)\b/.test(s))
    change.routeBy = 'fastest'
  return change
}

export function routingSummary(p: Routing) {
  return [
    p.routeBy && ranks[p.routeBy],
    p.maxWalk && 'Up to ' + p.maxWalk + ' min walking per leg',
    p.noDrive && 'No driving',
  ]
    .filter(Boolean)
    .join(' · ')
}
export function routingEdit(text: string, model: Trip = {}): Routing | undefined {
  if (
    /\b(?:add|move|remove|replace|swap|lock|stay|visit|day \d+|stop \d+|budget|hotel|restaurant|dinner|lunch|breakfast|museums?)\b/i.test(
      text,
    )
  )
    return
  const change: Routing = {}
  if (model.maxWalk) change.maxWalk = model.maxWalk
  if (model.noDrive !== undefined) change.noDrive = model.noDrive
  if (model.routeBy) change.routeBy = model.routeBy
  Object.assign(change, readRouting(text))
  if (Object.keys(change).length) return change
}
export function setRouting(plan: Plan, prefs: Routing): Plan {
  const profile = { ...plan.profile }
  delete profile.maxWalk
  delete profile.routeBy
  delete profile.noDrive
  if (prefs.maxWalk || prefs.routeBy || prefs.noDrive || prefs.access)
    profile.transport = 'Public transit'
  Object.assign(profile, prefs)
  if (profile.access === undefined) delete profile.access
  return { ...plan, profile }
}

export function previewRouting(source: Plan, day: number, change: Routing): Preview {
  const { routeBy, maxWalk, noDrive } = source.profile
  const plan = setRouting(source, {
    ...(routeBy ? { routeBy } : {}),
    ...(maxWalk ? { maxWalk } : {}),
    ...(noDrive ? { noDrive } : {}),
    ...change,
  })
  const description = (p: Trip) =>
    [p.transport, routingSummary(p), p.access].filter(Boolean).join(' · ') || 'Flexible'
  return {
    kind: 'preview',
    plan,
    focus: day,
    affected: [day],
    scope: 'Whole trip',
    title: 'Update travel preferences',
    before: description(source.profile),
    after: description(plan.profile),
    notes: [
      'Stops, reservations and hotels stay in place. Automatic routes and flexible times recalculate as you open each day. Manual routes stay selected unless driving is disabled.',
    ],
    warnings: [],
    hotel: false,
  }
}
