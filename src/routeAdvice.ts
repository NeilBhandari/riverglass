import { isPriority, type Priority } from '../shared/profile.ts'
import { dollars, fareQuote, taps } from './ctaFare.ts'
import { type schedule } from './itinerary.ts'
import { ranks } from './routePreferences.ts'

type Day = ReturnType<typeof schedule>
export function routeAdvice(
  day: Pick<Day, 'connections' | 'walkingMinutes' | 'missing' | 'minutes' | 'late' | 'longWalk'>,
) {
  if (!day.minutes) return
  const { walkingMinutes, minutes, connections, missing } = day
  const paid = connections.flatMap((c) => taps(c?.leg?.rides ?? []))
  const totals = [
    minutes + ' min of travel' + (missing ? ' on mapped legs' : ''),
    ...(walkingMinutes && walkingMinutes < minutes ? [walkingMinutes + ' min on foot'] : []),
    ...(paid.length ? [dollars(fareQuote(paid).regular) + ' CTA per adult'] : []),
  ]
  const candidates = connections.flatMap((c, slot) => {
    if (!c?.leg?.choices || !isPriority(c.mode)) return []
    const options = c.leg.choices
    const selected = c.mode
    const current = options[selected]
    const priority: Priority[] = day.late
      ? ['fastest', 'least', 'fewest', 'cheapest']
      : day.longWalk
        ? ['least', 'fastest', 'fewest', 'cheapest']
        : ['least', 'fewest', 'cheapest', 'fastest']
    return priority.flatMap((mode, rank) => {
      const next = options[mode]
      const time = next.minutes - current.minutes
      const walking = next.walking - current.walking
      const changes = next.changes - current.changes
      const cost = next.fare - current.fare
      const gain = { fastest: -time, least: -walking, fewest: -changes, cheapest: -cost }[mode]
      if (gain <= 0) return []
      const facts = [
        time === 0 ? 'same travel time' : Math.abs(time) + ' min ' + (time > 0 ? 'longer' : 'faster'),
        walking !== 0 && Math.abs(walking) + ' min ' + (walking > 0 ? 'more' : 'less') + ' walking',
        changes !== 0 &&
          Math.abs(changes) +
            (changes > 0 ? ' more' : ' fewer') +
            ' transfer' +
            (Math.abs(changes) === 1 ? '' : 's'),
        cost !== 0 &&
          dollars(Math.abs(cost)) + (cost > 0 ? ' more' : ' less') + ' per adult on this leg',
      ]
        .filter(Boolean)
        .join(', ')
      return [
        {
          key: c.key,
          slot,
          mode,
          rank,
          gain,
          lines: next.lines,
          facts,
          reason: ranks[selected] + ' via ' + current.lines + ' · ' + current.minutes + ' min',
        },
      ]
    })
  })
  // Show one actionable tradeoff without loading the other paths or changing any stops.
  const option = candidates.sort((a, b) => a.rank - b.rank || b.gain - a.gain)[0]
  const smart = connections.filter((c) => c?.leg?.choices && isPriority(c.mode))
  const longest = connections.reduce(
    (i, c, j) => ((c?.leg?.minutes ?? 0) > (connections[i]?.leg?.minutes ?? 0) ? j : i),
    0,
  )
  return {
    totals: totals.join(' · '),
    option,
    slot: option?.slot ?? longest,
    note:
      option?.reason ??
      (smart.length
        ? 'The selected CTA routes already tie or win on time, walking, transfers and fare among the options found.'
        : day.longWalk
          ? 'This day includes a long walk. Compare travel modes on the timeline.'
          : day.late
            ? 'Travel pushes the day past your time window. Try shortening a visit.'
            : ''),
  }
}
