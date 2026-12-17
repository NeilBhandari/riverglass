import type { Intent } from '../shared/edits.ts'
import { parseDay } from './editLanguage.ts'
import { schedule, setDay, validPlan, type Activity, type Plan } from './itinerary.ts'
import { snapshot, type Evaluate } from './balance.ts'
import { getItem, distance } from './discovery.ts'
import { seasonalMismatch } from './theme.ts'
import { profileRequirements } from './venueInfo.ts'

// A specific stop move still uses the normal edit path. Only a conditional
// request permits carrying the missed visits into a second day's preview.
const conditional =
  /\b(?:move|shift|push|defer|reschedule|carry|save|put|fit|roll)\s+(?:(?:over|back)\s+)?((?:anything|whatever|everything|what|any (?:visits?|stops?|activities))\s+(?:(?:that )?(?:we|i) (?:might |will |have to )?(?:miss(?:ed)?|skip|drop|can['’]?t fit|won['’]?t get to)|that (?:doesn['’]?t|won['’]?t) fit)|(?:the |any )?(?:missed|displaced|skipped|remaining missed) (?:stops?|visits?|activities))\s+(?:(?:over |back )?(?:to|for|on|into|until)\s+)?(?:the )?(tomorrow|next day|day \d+|last day|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i
export function readDeferral(text: string, plan: Plan, day: number, ops: Intent[]) {
  const match = text.match(conditional)
  const model = ops.filter((o) => o.action === 'defer')
  if (!match && !model.length) return
  const fail = {
    error: 'Choose one later day for missed visits. No visits will be dropped.',
    main: undefined,
    to: undefined,
  }
  if (
    /\b(?:not|never|don['’]t|avoid)\s+(?:to\s+)?(?:move|shift|push|defer|reschedule|carry|save|put|fit|roll|postpone)\b/i.test(
      text,
    ) ||
    model.length > 1
  )
    return fail
  const dest = match?.[2] ?? model[0].to
  const target = match?.[1] ?? model[0].target
  if (
    !dest ||
    !target ||
    !text.toLowerCase().includes(target.toLowerCase()) ||
    !text.toLowerCase().includes(dest.toLowerCase()) ||
    /\bstop\s*\d+\b/i.test(target)
  )
    return fail
  const n = /^(?:tomorrow|next day)$/i.test(dest) ? day + 1 : parseDay(dest, plan.profile, day)
  if (!n || n <= day || n > plan.profile.days!) return fail
  const main = match
    ? text.replace(match[0], '')
    : text
        .toLowerCase()
        .replace(target.toLowerCase(), '')
        .replace(dest.toLowerCase(), '')
        .replace(/\b(?:move|reschedule)\s*(?:(?:to|for|on|into|until)\s*)?(?=[,.!?]|$)/i, '')
  return { to: n, main, error: undefined }
}

export async function fitMissed(
  plan: Plan,
  day: number,
  missed: Activity[],
  evaluate: Evaluate,
  signal: AbortSignal,
  lookup?: Parameters<typeof schedule>[2],
) {
  const stops = plan.days[day]?.stops ?? []
  if (
    !missed.length ||
    missed.some(
      (s) =>
        !s.id ||
        s.time !== undefined ||
        s.locked ||
        s.price !== undefined ||
        s.waitAfter ||
        seasonalMismatch(getItem(s.id), plan.profile, day, ''),
    )
  )
    return
  const before = await evaluate(() => schedule(plan, day, lookup), signal)
  const old = snapshot(plan, day, before)
  const protectedLinks = new Set([
    ...Object.keys(plan.days[day]?.modes ?? {}),
    ...Object.keys(plan.days[day]?.detours ?? {}),
  ])
  const access = profileRequirements(plan.profile).access
  function meters(a?: { id?: string }, b?: { id?: string }) {
    return a?.id && b?.id ? distance(getItem(a.id).point, getItem(b.id).point) : 0
  }
  // Try a contiguous block at the lowest added-distance gaps first. The
  // scheduler validates actual transit, hours, buffers, stays and travel windows.
  const gaps = Array.from({ length: stops.length + 1 }, (_, i) => {
    const prev = stops[i - 1] ?? before.start,
      next = stops[i] ?? before.end
    return { i, cost: meters(prev, missed[0]) + meters(missed.at(-1), next) - meters(prev, next) }
  })
    .filter(({ i }) => !protectedLinks.has(before.connections[i]?.key ?? ''))
    .sort((a, b) => a.cost - b.cost)
  let best:
    | { plan: Plan; score: number; view: typeof before; diff: { from: typeof old; to: typeof old } }
    | undefined
  for (const { i } of gaps.slice(0, 5)) {
    signal.throwIfAborted()
    const draft = setDay(plan, day, [...stops.slice(0, i), ...missed, ...stops.slice(i)])
    if (!validPlan(draft)) continue
    const view = await evaluate(() => schedule(draft, day, lookup), signal)
    if (
      view.missing ||
      view.late ||
      view.conflict ||
      view.longWalk ||
      view.stops.some((s) => s.warnings.length) ||
      view.connections.some((c) => c?.trainFallback || (access && c?.leg?.steps))
    )
      continue
    const to = snapshot(draft, day, view)
    if (to.issues.some((issue) => !old.issues.includes(issue))) continue
    const score = to.minutes + to.walkingMinutes * 0.5 + Math.max(0, to.finish - old.finish) * 0.1
    if (!best || score < best.score) best = { plan: draft, diff: { from: old, to }, score, view }
  }
  return best
}
