import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { forecast, allowanceDefaults, type Allowances, validAllowances } from './budget.ts'
import { cash, clock, nameOf, schedule, setDay, type Plan } from './itinerary.ts'
import { reviewPlan, type Finding } from './review.ts'
import { reviewWithAI } from './plannerAI.ts'
import { conflictCount } from './suggestions.ts'
import { useWalking } from './walkClient.ts'
import { TripCheck } from './TripCheck.tsx'
import { TravelDefaults } from './TravelDefaults.tsx'
import { type DayReport, reportForAI } from './tripCheck.ts'

type Base = { plan: Plan; day: number; commit: (p: Plan, message: string) => void }
export function Spending({ plan, day, commit }: Base) {
  const settings = allowanceDefaults(plan)
  const p = plan.profile
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [edit, setEdit] = useState(!settings)
  const bill = forecast(plan, day)
  const fields: [keyof Allowances, string][] = [
    ['meal', 'Meal or snack'],
    ['visit', 'Other visit'],
    ['ride', 'Transit per day'],
  ]
  if (p.days! > 1 && p.lodging !== false) fields.push(['night', 'Room per night'])
  const next: Allowances = { meal: 0, visit: 0, ride: 0, night: settings?.night ?? 0 }
  const input = (key: keyof Allowances) => draft[key] ?? String(settings?.[key] ?? '')
  for (const [key] of fields) next[key] = input(key).trim() ? Number(input(key)) : NaN
  const valid = validAllowances(next)
  const diff = bill.remaining
  return (
    <div className="plan-box estimate">
      <strong>{settings ? 'Planning estimate' : 'Set planning allowances'}</strong>
      {settings && bill.total !== undefined && (
        <>
          <div className="estimate-total">
            {cash(bill.total, plan)}{' '}
            {diff !== undefined && (
              <span className={diff < 0 ? 'trip-warn' : ''}>
                {cash(Math.abs(diff), plan)} {diff < 0 ? 'over budget' : 'to spare'}
              </span>
            )}
          </div>
          <p>
            Includes {cash(bill.extras!, plan)} in allowances. Day {day} comes to about{' '}
            {cash(bill.day, plan)} including any overnight stay.{' '}
            {p.flights && 'Entered flights count once for the trip.'}
          </p>
          {bill.daily !== undefined && (
            <p>
              {bill.daily >= 0
                ? 'Aim for ' +
                  cash(bill.daily, plan) +
                  ' a day for the group after counted flights and lodging.'
                : 'Counted flights and lodging already exceed the budget.'}
            </p>
          )}
        </>
      )}
      {bill.total === undefined && <p>Trip too large to estimate accurately.</p>}
      {bill.unpriced > 0 && (
        <p>
          {bill.unpriced} {bill.unpriced === 1 ? 'item has' : 'items have'} no estimate yet.
        </p>
      )}
      <p>
        {settings
          ? 'USD estimates use listed adult admission where available. Entered prices take priority over estimates.'
          : 'Enter assumptions in ' + p.currency + '. No automatic currency conversion.'}{' '}
        Meals, visits and daily transport are per traveler. Rooms cover the group.
      </p>
      {edit ? (
        <>
          <div className="plan-fields">
            {fields.map(([k, title]) => (
              <label key={k}>
                {title}
                <input
                  type="number"
                  min={0}
                  max={1000000}
                  step="0.01"
                  inputMode="decimal"
                  value={input(k)}
                  onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <div className="plan-actions">
            <button
              className="solid-action"
              disabled={!valid}
              onClick={() => {
                commit({ ...plan, allowances: next }, 'Allowances updated.')
                setEdit(false)
                setDraft({})
              }}
            >
              Save allowances
            </button>
            {settings && (
              <button
                onClick={() => {
                  setDraft({})
                  setEdit(false)
                }}
              >
                Cancel
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <p>{fields.map(([k, label]) => label + ' ' + cash(settings?.[k] ?? 0, plan)).join(' · ')}</p>
          <button className="small-action" onClick={() => setEdit(true)}>
            Adjust allowances
          </button>
        </>
      )}
    </div>
  )
}

function Compare({
  plan,
  day,
  commit,
  previous,
  back,
  fix,
}: Base & { previous: ReturnType<typeof schedule>; back: () => void; fix?: string[] }) {
  const check = useWalking(useCallback(() => schedule(plan, day), [plan, day]))
  const view = check.value
  return (
    <div className="review-list">
      <strong>
        {fix ? 'Proposed times' : 'Proposed order'} · day {day}
      </strong>
      {fix && (
        <p>{fix.join(' · ')}. Flexible times stay flexible where possible. Locked visits stay put.</p>
      )}
      {view.stops.map(({ time, stop, warnings }, i) => (
        <div key={i}>
          <b>{clock(time)}</b> · {nameOf(stop)}
          {warnings.map((w) => (
            <p className="trip-warn" key={w}>
              {w}
            </p>
          ))}
        </div>
      ))}
      <p role="status">
        {check.loading ? (
          'Checking these routes…'
        ) : check.failed || view.missing || previous.missing ? (
          'Some travel times are unknown.'
        ) : (
          <>
            Travel · {previous.minutes} min → {view.minutes} min
            <br />
            Finish · {clock(previous.finish)} → {clock(view.finish)}
          </>
        )}
      </p>
      {!check.loading && view.late && (
        <p className="trip-warn">This order still runs past your finish window.</p>
      )}
      <div className="plan-actions">
        <button
          className="solid-action"
          disabled={check.loading || !!(fix && (check.failed || conflictCount(view)))}
          onClick={() =>
            commit(
              plan,
              fix
                ? 'Times updated for day ' + day + '.'
                : 'Reordered this day. Other days are unchanged.',
            )
          }
        >
          {fix ? 'Apply fix' : 'Apply order'}
        </button>
        <button onClick={back}>Keep original</button>
      </div>
    </div>
  )
}
type ReviewProps = Base & {
  optimize: () => void
  today: ReturnType<typeof schedule>
  ai: boolean
  focus: (f: Finding) => void
  close: () => void
}
export function Review({ plan, day, today, ai, focus, commit, close, optimize }: ReviewProps) {
  const { tips, data, order, repair } = useMemo(() => reviewPlan(plan, day, today), [plan, day, today])
  const [checked, setChecked] = useState<{ plan: Plan; rows: DayReport[] }>()
  const reports = checked?.plan === plan ? checked.rows : undefined
  const completed = useCallback(
    (rows?: DayReport[]) => {
      setChecked(rows ? { plan, rows } : undefined)
      show(undefined)
      pending.current?.abort()
      wait(false)
      fail('')
    },
    [plan],
  )
  const [answer, show] = useState<Awaited<ReturnType<typeof reviewWithAI>>>()
  const [busy, wait] = useState(false),
    [error, fail] = useState('')
  const [preview, compare] = useState<Plan>()
  const pending = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => pending.current?.abort(), [])
  async function ask() {
    const controller = new AbortController()
    pending.current = controller
    wait(true)
    fail('')
    try {
      const result = await reviewWithAI(reports ? reportForAI(data, reports) : data, controller.signal)
      if (!controller.signal.aborted) show(result)
    } catch (e) {
      if (!controller.signal.aborted)
        fail(
          e instanceof Error && e.message === 'AI paused'
            ? 'AI paused. Your local review is ready.'
            : 'AI unavailable. Your local review is ready.',
        )
    } finally {
      if (!controller.signal.aborted) wait(false)
    }
  }
  if (preview)
    return (
      <div className="plan-box">
        <Compare
          previous={today}
          fix={preview === repair?.plan ? repair.changes : undefined}
          plan={preview}
          day={day}
          commit={commit}
          back={() => compare(undefined)}
        />
      </div>
    )
  const priority = answer?.review.focus
  const applicable = reports?.some((r) => r.issues.length)
    ? tips.filter((t) => t.key !== 'balanced')
    : tips
  const findings = priority
    ? applicable.slice().sort((a, b) => Number(b.key === priority) - Number(a.key === priority))
    : applicable
  return (
    <div className="plan-box review-list">
      <strong>Trip review</strong>
      <button className="optimize-action" onClick={optimize}>
        Optimize whole trip
      </button>
      <TripCheck
        plan={plan}
        visit={(n) => focus({ day: n, key: 'reorder', text: '' })}
        completed={completed}
      />
      <TravelDefaults profile={plan.profile} />
      <p>
        The quick review below uses loaded routes on day {day} and planned times on other days. Check
        holiday hours before visiting.
      </p>
      {plan.profile.diet && (
        <p>
          Check menus and ingredients with each venue. Listed options can change and allergy safety is
          unverified.
        </p>
      )}
      {plan.profile.access && (
        <p>
          Confirm step-free access directly. The guide covers some venues, and routes may include stairs.
        </p>
      )}
      {plan.memory && (
        <div className="finding">
          <b>Conversation memory</b>
          <p>
            “It” refers to {nameOf(plan.days[plan.memory.day].stops[plan.memory.index])} on day{' '}
            {plan.memory.day}. Only this reference is saved with the trip.
          </p>
          <button
            className="small-action"
            onClick={() => {
              const next = { ...plan }
              delete next.memory
              commit(next, 'Forgot the last stop reference.')
            }}
          >
            Forget this stop
          </button>
        </div>
      )}
      {answer ? (
        <div className="coach" role="status">
          <b>{answer.provider}</b> · {answer.review.advice || 'Priority shown first below.'}
        </div>
      ) : ai ? (
        <>
          <button className="solid-action" disabled={busy} onClick={ask}>
            {busy ? 'Reviewing…' : 'Ask AI to review'}
          </button>
          <p>
            Only counts, pace, travel and break minutes, and issue types go to Groq or Cloudflare.{' '}
            {reports && 'Includes your whole-trip route check.'}
          </p>
        </>
      ) : (
        <p>On-device review. Enable AI below for a second opinion.</p>
      )}
      {error && <p role="status">{error}</p>}
      {repair && (
        <div className="finding">
          <b>Day {day} · Adjust times</b>
          <p>{repair.changes.slice(0, 2).join(' · ')}</p>
          <button className="small-action" onClick={() => compare(repair.plan)}>
            Preview fix
          </button>
        </div>
      )}
      {findings.map((f, i) => (
        <div className="finding" key={f.key + i}>
          {f.day && <b>Day {f.day} · </b>}
          {f.text}
          {f.key === 'reorder' && f.day === day && order ? (
            <button className="small-action" onClick={() => compare(setDay(plan, day, order.stops))}>
              Preview order
            </button>
          ) : (
            (f.day || ['budget', 'forecast', 'unpriced', 'flexible'].includes(f.key)) && (
              <button className="small-action" onClick={() => focus(f)}>
                {f.index !== undefined && f.day === day
                  ? 'Edit stop'
                  : f.day
                    ? 'View day ' + f.day
                    : f.key === 'flexible'
                      ? 'Set dates'
                      : 'View budget'}
              </button>
            )
          )}
        </div>
      ))}
      <button className="small-action" onClick={close}>
        Close review
      </button>
    </div>
  )
}
