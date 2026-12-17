import type { Plan } from './itinerary.ts'
import type { RideStep } from './walkEngine.ts'

// Adult Ventra transit value. Keep all arithmetic in cents and seconds.
export type Tap = { at: number; cents: number }
export function taps(rides: RideStep[], day = 1): Tap[] {
  return rides
    .filter((r) => !r.through)
    .map((r) => ({
      at: (day - 1) * 86400 + r.boardAt,
      cents: r.vehicle === 'bus' ? 225 : r.from === "O'Hare" ? 500 : 250,
    }))
}
const passes = [
  [1, 500],
  [3, 1500],
  [7, 2000],
  [30, 7500],
] as const
export function fareQuote(boardings: Tap[]) {
  const rides = boardings.slice().sort((a, b) => a.at - b.at)
  const n = rides.length
  // A paid tap opens a two-hour window for at most two more rides.
  function next(i: number) {
    let j = i + 1
    while (j < n && j < i + 3 && rides[j].at - rides[i].at < 7200) j++
    return j
  }
  const daily = new Map<number, number>()
  for (const ride of rides) daily.set(1 + Math.floor(ride.at / 86400), 0)
  let regular = 0,
    transfers = 0
  for (let i = 0; i < n;) {
    const { at, cents } = rides[i]
    const day = 1 + Math.floor(at / 86400)
    daily.set(day, (daily.get(day) ?? 0) + cents)
    regular += cents
    const j = next(i)
    transfers += j - i - 1
    i = j
  }
  // Cheapest combination of full-fare taps and rolling passes. An unused
  // portion of yesterday's pass still counts on today's first journey.
  const cost = new Float64Array(n + 1)
  const choices: { end: number; days: number }[] = []
  const ends = passes.map(() => n)
  for (let i = n - 1; i >= 0; i--) {
    const j = next(i)
    cost[i] = rides[i].cents + cost[j]
    choices[i] = { end: j, days: 0 }
    passes.forEach(([days, price], k) => {
      while (ends[k] > i + 1 && rides[ends[k] - 1].at >= rides[i].at + days * 86400) ends[k]--
      const end = ends[k]
      if (price + cost[end] < cost[i]) {
        cost[i] = price + cost[end]
        choices[i] = { end, days }
      }
    })
  }
  const tickets: { days: number; at: number }[] = []
  for (let i = 0; i < n; i = choices[i].end) {
    if (choices[i].days) tickets.push({ days: choices[i].days, at: rides[i].at })
  }
  return { regular, transfers, daily, best: cost[0], tickets }
}
export const dollars = (cents: number) => '$' + (cents / 100).toFixed(2)

export function fareDays(plan: Plan) {
  const days = new Set(
    Object.keys(plan.days)
      .map(Number)
      .filter((n) => plan.days[n].stops.length > 0),
  )
  // A hotel change can be the only scheduled connection on an otherwise open day.
  const ends = new Set(plan.stays.map((s) => s.until))
  for (const stay of plan.stays) if (ends.has(stay.from)) days.add(stay.from)
  return [...days].sort((a, b) => a - b)
}
