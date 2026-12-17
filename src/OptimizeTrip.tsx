import { useEffect, useState } from 'react'
import { ArrowRight, LockKeyhole } from 'lucide-react'
import { balance, type Proposal, type Summary } from './balance.ts'
import { coordinate, type RequestPlan } from './coordinate.ts'
import { resolveWalking } from './walkClient.ts'
import { clock, nameOf, type Plan } from './itinerary.ts'
import { loadGuide } from './guide.ts'
import './optimizeTrip.css'

export type RequestView = { request: RequestPlan; origin: string; prompt?: string; done: number }
function Overview({ day }: { day: Summary }) {
  return (
    <div className="opt-timeline">
      {day.rows.map((r, i) => (
        <div key={i}>
          <time>{clock(r.time)}</time>
          <span>
            {r.name} {r.locked && <LockKeyhole size={12} aria-label="Locked" />}
          </span>
        </div>
      ))}
      {!day.rows.length && <p>No visits</p>}
      <small>
        {day.minutes} min travel · {day.walkingMinutes} min walking · finish {clock(day.finish)}
      </small>
    </div>
  )
}

export function OptimizeTrip({
  plan,
  day,
  view,
  apply,
  close,
  edit,
}: {
  plan: Plan
  day: number
  view: RequestView
  apply: (next: Plan, text: string) => void
  close: () => void
  edit: () => void
}) {
  const { request, origin, prompt } = view
  const [include, setInclude] = useState(false)
  const [done, progress] = useState(view.done)
  const [result, show] = useState<Proposal>()
  const [error, fail] = useState(false)
  const [status, tell] = useState('Reading your itinerary')
  const [attempt, retry] = useState(0)
  const [limit, more] = useState(5)
  const auto = request.kind === 'balance'
  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    const notify = (text: string) => {
      if (!signal.aborted) tell(text)
    }
    async function start() {
      if (
        request.kind === 'coordinate' &&
        request.actions.some((a) => a.action === 'add' || a.action === 'replace')
      )
        await loadGuide()
      signal.throwIfAborted()
      const value =
        request.kind === 'balance'
          ? await balance(plan, include, resolveWalking, signal, notify)
          : await coordinate(plan, day, request, done, resolveWalking, signal, notify)
      if (!signal.aborted) show(value)
    }
    const t = setTimeout(
      () =>
        start().catch(() => {
          if (!signal.aborted) fail(true)
        }),
      0,
    )
    return () => {
      clearTimeout(t)
      controller.abort()
    }
  }, [plan, day, request, include, done, attempt])
  function reset() {
    show(undefined)
    fail(false)
    tell('Rechecking the plan')
    more(5)
  }
  const changes = result?.diff ?? []
  const sum = (key: 'from' | 'to', metric: 'minutes' | 'walkingMinutes' | 'unknown') =>
    changes.reduce((s, v) => s + v[key][metric], 0)
  return (
    <section className="plan-box optimize-trip" aria-label="Compare itinerary">
      <div className="opt-head">
        <strong>{auto ? 'Optimize whole trip' : 'Your revised plan'}</strong>
        <button onClick={close}>{result || error ? 'Keep original' : 'Cancel'}</button>
      </div>
      {prompt && (
        <details className="opt-request">
          <summary>Your request · {origin}</summary>
          <p className="go-quote">{prompt}</p>
        </details>
      )}
      {auto ? (
        <>
          <p>
            I’ll compare routes and schedules, keeping locked visits and hotels in place. Manually routed
            days stay as planned.
          </p>
          <label>
            <input
              type="checkbox"
              checked={include}
              onChange={(e) => {
                reset()
                setInclude(e.target.checked)
              }}
            />{' '}
            Allow visits on open days
          </label>
        </>
      ) : (
        <label>
          Day {day} · Resume after
          <select
            value={done}
            aria-label="Resume after"
            onChange={(e) => {
              reset()
              progress(+e.target.value)
            }}
          >
            <option value={0}>Before the first visit</option>
            {plan.days[day]?.stops.map((s, i) => (
              <option key={i} value={i + 1}>
                After {i + 1} · {nameOf(s)}
              </option>
            ))}
          </select>
        </label>
      )}
      {error ? (
        <>
          <p role="alert">I couldn’t verify the routes. Your trip is unchanged.</p>
          <button
            className="small-action"
            onClick={() => {
              reset()
              retry(attempt + 1)
            }}
          >
            Retry comparison
          </button>
        </>
      ) : !result ? (
        <p role="status">{status}…</p>
      ) : (
        <>
          <p role="status">
            {result.issue ??
              (result.plan
                ? changes.length +
                  (changes.length === 1 ? ' day changes' : ' days change') +
                  ' · ' +
                  result.checked +
                  ' checked'
                : 'No better fit found within your constraints.')}
          </p>
          {result.plan && (
            <>
              <div className="go-stats">
                <span>
                  Travel
                  <b>
                    {sum('from', 'minutes')} → {sum('to', 'minutes')} min
                  </b>
                </span>
                <span>
                  Walking
                  <b>
                    {sum('from', 'walkingMinutes')} → {sum('to', 'walkingMinutes')} min
                  </b>
                </span>
              </div>
              <small>Totals for changed days only</small>
              {result.notes.slice(0, limit * 2).map((s, i) => (
                <p key={i}>{s}</p>
              ))}
              {changes.slice(0, limit).map(({ from, to }) => (
                <details key={to.day}>
                  <summary>
                    Day {to.day} · {from.minutes} → {to.minutes} min travel
                  </summary>
                  <b>Original</b>
                  <Overview day={from} />
                  <b>Proposed</b>
                  <Overview day={to} />
                  {to.issues.map((s, i) => (
                    <p key={i} className="trip-warn">
                      {s}
                    </p>
                  ))}
                </details>
              ))}
              {(changes.length > limit || result.notes.length > limit * 2) && (
                <button onClick={() => more(limit + 5)}>Show more changes</button>
              )}
              {!!sum('to', 'unknown') && (
                <p>{sum('to', 'unknown')} visits with unknown hours. Confirm before going.</p>
              )}
              {changes.some((x) => x.to.sample) && <p>Some transit estimates use a sample weekday.</p>}
            </>
          )}
          {!!result.remaining && (
            <p className="trip-warn">
              {result.remaining} {result.remaining === 1 ? 'day still needs' : 'days still need'} review.
              Check whole trip for details.
            </p>
          )}
          {result.plan ? (
            <button
              className="solid-action"
              onClick={() =>
                apply(
                  result.plan!,
                  'Updated ' +
                    changes.length +
                    (changes.length === 1 ? ' day.' : ' days.') +
                    ' Other days are unchanged.',
                )
              }
            >
              Apply changes <ArrowRight size={15} />
            </button>
          ) : (
            <p>Nothing changed.</p>
          )}
        </>
      )}
      {prompt && (
        <button className="small-action" onClick={edit}>
          Edit request
        </button>
      )}
    </section>
  )
}
