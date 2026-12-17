import { useCallback, useEffect, useMemo, useState } from 'react'
import { schedule, type Plan } from './itinerary.ts'
import { fareDays, dollars, fareQuote, taps, type Tap } from './ctaFare.ts'
import { useWalking } from './walkClient.ts'
import { clock } from './hours.ts'
import { allowanceDefaults, forecast } from './budget.ts'

type DayCost = { taps: Tap[]; gaps: number; other: boolean }
function PriceDay({ plan, day, finish }: { plan: Plan; day: number; finish: (row: DayCost) => void }) {
  // Keep only one day's geometry alive while pricing a trip, even for long stays.
  const calc = useWalking(
    useCallback(() => {
      const result = schedule(plan, day)
      const legs = result.connections.flatMap((c) => (c?.leg ? [c.leg] : []))
      return {
        taps: legs.flatMap((l) => taps(l.rides ?? [], day)),
        gaps: result.missing,
        other: legs.some((l) => l.mode === 'drive' || l.mode === 'bike'),
      }
    }, [plan, day]),
  )
  useEffect(() => {
    if (!calc.loading && !calc.failed) finish(calc.value)
  }, [calc.loading, calc.failed, calc.value, finish])
  return calc.failed ? (
    <button className="text-action" onClick={calc.retry}>
      Retry day {day}
    </button>
  ) : (
    <p role="status">Checking day {day}…</p>
  )
}

export function TransitBudget({ plan }: { plan: Plan }) {
  const [run, setRun] = useState<{ plan: Plan; rows: DayCost[] }>()
  const days = useMemo(() => fareDays(plan), [plan])
  const rows = run?.plan === plan ? run.rows : undefined
  const add = useCallback(
    (row: DayCost) =>
      setRun((state) =>
        state && state.plan === plan && state.rows === rows
          ? { plan, rows: [...state.rows, row] }
          : state,
      ),
    [plan, rows],
  )
  if (!days.length) return null
  if (!rows)
    return (
      <div className="plan-box">
        <strong>CTA fares & passes</strong>
        <p>Compare the scheduled rides on your planned days. This may load route data.</p>
        <button className="small-action" onClick={() => setRun({ plan, rows: [] })}>
          Check CTA fares
        </button>
      </div>
    )
  if (rows.length < days.length)
    return (
      <div className="plan-box">
        <PriceDay key={days[rows.length]} day={days[rows.length]} plan={plan} finish={add} />
        <button className="text-action" onClick={() => setRun(undefined)}>
          Cancel
        </button>
      </div>
    )
  const all = rows.flatMap((r) => r.taps)
  const { regular, best, tickets, transfers, daily } = fareQuote(all)
  const missing = rows.reduce((count, r) => count + r.gaps, 0)
  const people = plan.profile.travelers ?? 1
  const group = (amount: number) => dollars(people * amount)
  const settings = allowanceDefaults(plan)
  const subtotal =
    settings &&
    (plan.profile.currency ?? 'USD') === 'USD' &&
    !missing &&
    !rows.some((r) => r.other) &&
    days.length === plan.profile.days
      ? forecast(plan, 1, { ...settings, ride: 0 }).total
      : undefined
  return (
    <div className="plan-box estimate" aria-live="polite">
      <strong>CTA fares & passes · USD</strong>
      {!all.length ? (
        <p>No scheduled CTA rides found.</p>
      ) : (
        <>
          <div className="estimate-total">
            {group(best)} <span>for {people === 1 ? 'one adult' : people + ' adults'}</span>
          </div>
          <p>
            {all.length} taps per rider · {transfers} free {transfers === 1 ? 'transfer' : 'transfers'}{' '}
            with Ventra. Pay as you go would cost {group(regular)} for the group.
          </p>
          {tickets.length ? (
            <>
              <p>
                Your group saves {group(regular - best)} if each rider uses the following passes plus
                remaining single fares.
              </p>
              {tickets.map((t) => (
                <div key={t.at}>
                  {t.days}-day pass · Day {1 + Math.floor(t.at / 86400)} at{' '}
                  {clock(Math.floor((t.at % 86400) / 60))}
                </div>
              ))}
            </>
          ) : (
            <p>Pay as you go is at least as cheap as a pass.</p>
          )}
          <details>
            <summary>Daily pay-as-you-go fares</summary>
            {[...daily].map(([n, c]) => (
              <p key={n}>
                Day {n} · {group(c)} for the group
              </p>
            ))}
          </details>
          {typeof subtotal === 'number' && (
            <p>
              Trip estimate with these fares replacing the daily transport allowance ·{' '}
              {dollars(Math.round(subtotal * 100) + people * best)}
            </p>
          )}
        </>
      )}
      {!!missing && (
        <p className="trip-warn">{missing} unresolved connection(s) excluded. Totals are partial.</p>
      )}
      <p>
        Scheduled CTA rides only. Each rider uses a separate Ventra card at full fare. Passes start at
        first use. Allowances stay unchanged.{' '}
        <a href="https://www.transitchicago.com/fares/" target="_blank" rel="noreferrer">
          CTA fare rules
        </a>
      </p>
    </div>
  )
}
