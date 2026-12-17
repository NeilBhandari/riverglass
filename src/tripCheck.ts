import { schedule, nameOf, type Plan } from './itinerary.ts'
import { fareDays } from './ctaFare.ts'
import { clock, visitHours, weekday } from './hours.ts'

export type Today = ReturnType<typeof schedule>
export function checkDays(plan: Plan) {
  // Only materialize dates that have visits or changes of lodging, even for long stays.
  return fareDays(plan)
}
export function inspectDay(plan: Plan, day: number, view: Today) {
  const issues: string[] = []
  const dow = weekday(plan.profile.start, day)
  let unknown = 0,
    sample = false
  const { stops, connections, minutes, walkingMinutes, finish } = view
  for (const [i, s] of stops.entries()) {
    if (!visitHours(s.stop.id, dow, plan.profile, false, day)) unknown++
    const name = nameOf(s.stop)
    const previous = stops[i - 1]
    const arrival =
      (previous
        ? previous.time + previous.stop.duration + (previous.stop.waitAfter ?? 0)
        : view.timing.start) + (s.leg?.minutes ?? 0)
    if (s.stop.locked && s.time < arrival)
      issues.push(name + ' · ' + (arrival - s.time) + ' min late for the locked time')
    else if (s.warnings.length) issues.push(name + ' · ' + s.warnings.join(', '))
    if (previous && s.time >= arrival && s.time < arrival + view.timing.buffer)
      issues.push(name + ' · only ' + (s.time - arrival) + ' min to spare')
    if (!s.leg && (i > 0 || view.start)) issues.push('Unverified travel to ' + name)
  }
  if (view.end && !view.back && (stops.length || (view.start && view.end !== view.start)))
    issues.push('Unverified travel to ' + nameOf(view.end))
  for (const c of connections) {
    if (!c) continue
    if (c.trainFallback) issues.push('No transit match. Check the walk to ' + nameOf({ id: c.to }))
    if (c.leg?.service?.includes('Sample')) sample = true
  }
  if (view.late) issues.push('Finish at ' + clock(finish) + ' is beyond your flexible window')
  if (view.longWalk) issues.push('A leg exceeds your walking preference')
  if (minutes >= 120 && minutes > stops.reduce((n, s) => n + s.stop.duration, 0))
    issues.push('More time traveling than visiting')
  const flags: import('../shared/review.ts').Flag[] = []
  if (stops.some((s) => s.outside)) flags.push('closed')
  if (stops.some((s) => s.stop.locked && s.warnings.length)) flags.push('booking')
  if (view.late) flags.push('overrun')
  if (view.longWalk) flags.push('walking')
  if (issues.length && !flags.length) flags.push('travel')
  return { day, minutes, walkingMinutes, finish, issues, unknown, sample, flags, missing: view.missing }
}
export type DayReport = ReturnType<typeof inspectDay>
export function reportForAI(summary: import('../shared/review.ts').ReviewRequest, rows: DayReport[]) {
  const flags = new Set(summary.flags)
  if (rows.some((r) => r.missing)) flags.add('travel')
  if (rows.some((r) => r.unknown)) flags.add('hours')
  for (const r of rows) for (const flag of r.flags) flags.add(flag)
  if (flags.size > 1) flags.delete('balanced')
  return {
    ...summary,
    flags: [...flags],
    checked: {
      days: rows.length,
      flagged: rows.filter((r) => r.issues.length).length,
      walking: rows.reduce((n, r) => n + r.walkingMinutes, 0),
    },
  }
}
