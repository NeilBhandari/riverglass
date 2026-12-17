import { createPortal } from 'react-dom'
import { cash, clock, costOf, labels, nameOf, schedule, type Plan } from './itinerary.ts'
import { calendar } from './tripForms.tsx'

// Use the browser's local print / PDF service. Do not fetch routes for
// other days or print uncertain travel times as if they were confirmed.
export function TripPrint({ plan }: { plan: Plan }) {
  const bill = costOf(plan)
  return createPortal(
    <article className="rg-paper">
      <header>RIVERGLASS &nbsp; / &nbsp; CHICAGO</header>
      <h1>{plan.title}</h1>
      <p>
        {plan.profile.days} {plan.profile.days === 1 ? 'day' : 'days'} · {plan.profile.travelers}{' '}
        {plan.profile.travelers === 1 ? 'traveler' : 'travelers'} ·{' '}
        {plan.profile.start === 'Flexible' ? 'Flexible dates' : plan.profile.start}
      </p>
      {plan.stays.length > 0 && (
        <>
          <h2>Stays</h2>
          {plan.stays.map((s) => (
            <p key={s.from}>
              Day {s.from} to {s.until} · {nameOf(s)}{' '}
              {s.rate !== undefined && ' · ' + cash(s.rate, plan) + ' per night'}
            </p>
          ))}
        </>
      )}
      {Object.keys(plan.days)
        .map(Number)
        .filter((n) => plan.days[n].stops.length > 0)
        .map((n) => {
          const day = schedule(plan, n, () => undefined)
          return (
            <section key={n}>
              <h2>
                Day {n} &nbsp; {calendar(plan, n)}
              </h2>
              {day.start && <p>Start at {nameOf(day.start)}</p>}
              {day.stops.map(({ stop }, i) => (
                <p key={i}>
                  {day.connections[i] && <small>{labels[day.connections[i]!.mode]} → </small>}
                  <strong>
                    {stop.time !== undefined && clock(stop.time) + ' · '}
                    {nameOf(stop)}
                  </strong>
                  {' · ' + stop.duration + ' min'}
                  {stop.waitAfter && ' · ' + stop.waitAfter + ' min delay after'}
                  {stop.price !== undefined &&
                    ' · ' + cash(stop.price, plan) + (stop.perPerson ? ' per person' : '')}
                </p>
              ))}
              {day.end && (
                <p>
                  {day.connections[day.stops.length] &&
                    labels[day.connections[day.stops.length]!.mode] + ' → '}
                  Stay at {nameOf(day.end)}
                </p>
              )}
            </section>
          )
        })}
      {bill.total > 0 && <h2>Recorded costs · {cash(bill.total, plan)}</h2>}
      <footer>
        Only days with plans and fixed start times are shown. Check the interactive trip for travel
        estimates.
      </footer>
    </article>,
    document.body,
  )
}
