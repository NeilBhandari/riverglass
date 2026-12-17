import type { Flag, ReviewRequest } from '../shared/review.ts'
import { cash, clock, costOf, nameOf, schedule, type Plan } from './itinerary.ts'
import { forecast } from './budget.ts'
import { getItem } from './discovery.ts'
import { foodTypes } from './guide.ts'
import { orderStops } from './optimize.ts'
import { hoursOf } from './hours.ts'

export type Finding = { key: Flag; text: string; day?: number; index?: number }
export function reviewPlan(plan: Plan, day: number, today: ReturnType<typeof schedule>) {
  const p = plan.profile
  const tips = new Map<Flag, Finding>()
  function add(key: Flag, text: string, n?: number, index?: number) {
    if (!tips.has(key)) tips.set(key, { key, text, day: n, index })
  }
  let unknown = 0
  const seen = new Map<string, number>()
  const numbers = [
    day,
    ...Object.keys(plan.days)
      .map(Number)
      .filter((n) => n !== day),
  ]
  for (const n of numbers) {
    // Other days are checked against listed hours and fixed times, not unseen routes.
    const view = n === day ? today : schedule(plan, n, () => undefined)
    for (const [i, row] of view.stops.entries()) {
      const { stop, time, warnings } = row
      const name = nameOf(stop)
      if (row.outside)
        add(
          'closed',
          name + ' at ' + clock(time) + ' falls outside listed hours. Check the date or move this stop.',
          n,
          i,
        )
      if (stop.time !== undefined && warnings.length && !row.outside)
        add(
          'booking',
          name +
            ' has a fixed time that conflicts with the schedule. Check the preceding stop or move the appointment.',
          n,
          i,
        )
      if (stop.id && !hoursOf(stop.id)) unknown++
      if (stop.id) {
        const other = seen.get(stop.id)
        if (other)
          add(
            'repeat',
            name +
              (other === n ? ' appears twice.' : ' is also on day ' + other + '.') +
              ' Keep both visits only if planned.',
            n,
            i,
          )
        else seen.set(stop.id, n)
      }
    }
    if (view.late)
      add(
        'overrun',
        'The day ends around ' + clock(view.finish) + '. Shorten a visit or adjust the finish window.',
        n,
      )
    if (
      view.stops.length >= 3 &&
      view.finish - view.timing.start >= 300 &&
      !view.stops.some(({ stop }) => stop.id && foodTypes.has(getItem(stop.id).kind))
    )
      add('break', 'There’s a long stretch without a listed meal. Leave room for a food stop.', n)
  }
  if (today.missing)
    add('travel', 'Some travel times are unknown. Check the gaps before confirming appointments.', day)
  if (today.longWalk)
    add('walking', 'A walk exceeds your short-walk preference. Compare travel modes.', day)
  const cost = costOf(plan),
    estimate = forecast(plan, day)
  if (cost.remaining !== undefined && cost.remaining < 0)
    add(
      'budget',
      'Entered costs exceed your budget by ' +
        cash(-cost.remaining, plan) +
        '. Review your largest costs.',
    )
  else if (estimate.remaining !== undefined && estimate.remaining < 0)
    add(
      'forecast',
      'Estimated spending exceeds your budget by ' +
        cash(-estimate.remaining, plan) +
        '. Adjust allowances or choose fewer paid stops.',
    )
  if (estimate.unpriced)
    add('unpriced', estimate.unpriced + ' costs still need a price. The budget is incomplete.')
  if (unknown)
    add('hours', 'Hours still need checking at ' + unknown + (unknown === 1 ? ' stop.' : ' stops.'))
  if (!p.start || p.start === 'Flexible')
    add('flexible', 'Set dates to check weekday closures and train schedules.')
  if (!today.stops.length) add('empty', 'This day is open. Add a stop or leave it free.', day)
  const order = orderStops(plan, day)
  if (order)
    add(
      'reorder',
      order.saved > 0
        ? 'A different order saves about ' +
            (order.saved / 1000).toFixed(1) +
            ' km in straight-line distance.'
        : 'A different order may fit opening hours better.',
      day,
    )
  if (!tips.size)
    add(
      'balanced',
      'No scheduling conflicts found. Confirm venue hours and travel times before leaving.',
    )
  const data: ReviewRequest = {
    review: true,
    days: p.days!,
    pace: p.pace ?? 'Balanced',
    stops: today.stops.length,
    travel: today.minutes,
    buffer: today.timing.buffer,
    flags: [...tips.keys()],
  }
  return { data, tips: [...tips.values()], order }
}
