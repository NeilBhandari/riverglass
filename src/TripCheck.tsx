import { useState, useMemo, useEffect, useCallback, useRef } from 'react'
import { CircleCheck, Download } from 'lucide-react'
import { schedule, gaps, type Plan } from './itinerary.ts'
import { useWalking } from './walkClient.ts'
import { inspectDay, checkDays, type DayReport, type Today } from './tripCheck.ts'
import { newBook, addDay, finishBook, type Book } from './offlineGuide.ts'

type Run = { plan: Plan; count: number; reports?: DayReport[]; book?: Book; url?: string }
function OneDay({ plan, day, finish }: { plan: Plan; day: number; finish: (v: Today) => void }) {
  const calc = useWalking(useCallback(() => schedule(plan, day), [plan, day]))
  useEffect(() => {
    if (calc.loading || calc.failed) return
    const timer = setTimeout(() => finish(calc.value), 0)
    return () => clearTimeout(timer)
  }, [calc.loading, calc.failed, calc.value, finish])
  return calc.failed ? (
    <button className="small-action" onClick={calc.retry}>
      Retry day {day}
    </button>
  ) : null
}
export function TripCheck({
  plan,
  visit,
  completed,
}: {
  plan: Plan
  visit: (n: number) => void
  completed: (rows?: DayReport[]) => void
}) {
  const days = useMemo(() => checkDays(plan), [plan])
  const [run, set] = useState<Run>()
  const [limit, more] = useState(5)
  const [error, fail] = useState('')
  const busy = useRef<Run | undefined>(undefined)
  const collected = useRef<DayReport[]>([])
  const state = run?.plan === plan ? run : undefined
  const rows = state?.reports
  const i = state?.count ?? 0
  const next = days[i]
  const book = state?.book
  const url = state?.url
  useEffect(() => completed(rows), [completed, rows])
  useEffect(
    () => () => {
      book?.abort.abort()
    },
    [book],
  )
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url)
    },
    [url],
  )
  const finish = useCallback(
    async (today: Today) => {
      if (!state || busy.current === state) return
      busy.current = state
      try {
        const item = inspectDay(plan, next, today)
        if (book) await addDay(book, item, today)
        if (book?.abort.signal.aborted) return
        const batch = collected.current
        batch.push(item)
        const count = batch.length
        const reports = count === days.length ? batch : undefined
        const file = book && reports ? await finishBook(book) : undefined
        if (book?.abort.signal.aborted) return
        set((prev) => (prev === state ? { ...state, count, reports, url: file } : prev))
      } catch {
        if (!book?.abort.signal.aborted) {
          fail(
            'The offline map could not be prepared. Check your connection or save one day in Travel mode.',
          )
          set(undefined)
        }
      }
    },
    [state, plan, book, next, days.length],
  )
  if (!days.length) return <p>There are no scheduled visits or hotel changes to check.</p>
  const open = plan.profile.days! - days.length
  const nights =
    plan.profile.hotel === 'Already arranged'
      ? 0
      : gaps(plan.stays, plan.profile.days!).reduce((n, g) => n + g.until - g.from, 0)
  function start(offline = false) {
    more(5)
    fail('')
    collected.current = []
    set({ plan, count: 0, book: offline ? newBook() : undefined })
  }
  function clear() {
    busy.current = undefined
    collected.current = []
    set(undefined)
  }
  const warnings = rows?.filter((r) => r.issues.length) ?? []
  return (
    <section className="check-trip" aria-label="Whole-trip check">
      {!state ? (
        <>
          <button className="check-action" onClick={() => start()}>
            <CircleCheck size={16} />
            Check whole trip
          </button>
          <p>
            Check travel, hours and connections across {days.length} planned{' '}
            {days.length === 1 ? 'day' : 'days'}. Loads routes one day at a time.
          </p>
        </>
      ) : !rows ? (
        <div role="status">
          <strong>
            {book ? 'Saving map' : 'Checking routes'} · Day {next}
          </strong>
          <progress aria-label="Planned days checked" max={days.length} value={i} />
          <p>
            {i} of {days.length} complete
          </p>
          <OneDay key={next} plan={plan} day={next} finish={finish} />
          <button className="small-action" onClick={clear}>
            Cancel check
          </button>
        </div>
      ) : (
        <>
          <strong role="status">
            {i} {i === 1 ? 'day' : 'days'} checked ·{' '}
            {warnings.length ? warnings.length + ' to review' : 'No route conflicts found'}
          </strong>
          <p>
            {rows.reduce((n, r) => n + r.minutes, 0)} min known travel ·{' '}
            {rows.reduce((n, r) => n + r.walkingMinutes, 0)} min on foot
          </p>
          <p>
            {rows.reduce((n, r) => n + r.unknown, 0)} visits with unknown hours
            {open ? ' · ' + open + ' open days' : ''}
            {nights ? ' · ' + nights + ' unassigned nights' : ''}
          </p>
          {rows.some((r) => r.sample) && (
            <p className="trip-warn">Some transit legs use a sample weekday.</p>
          )}
          {plan.profile.start === 'Flexible' && (
            <p>Set dates to check the weekday and service calendar.</p>
          )}
          {[...warnings, ...rows.filter((r) => !r.issues.length)].slice(0, limit).map((r) => (
            <details key={r.day}>
              <summary>
                Day {r.day} · {r.issues.length ? r.issues.length + ' flags' : r.minutes + ' min travel'}
              </summary>
              <p>
                {r.minutes} min known travel · {r.unknown} visits with unknown hours
              </p>
              <ul>
                {r.issues.map((issue, i) => (
                  <li key={i}>{issue}</li>
                ))}
              </ul>
              <button className="small-action" onClick={() => visit(r.day)}>
                Open day {r.day}
              </button>
            </details>
          ))}
          {limit < rows.length && (
            <button className="small-action" onClick={() => more(limit + 10)}>
              More days
            </button>
          )}
          <button className="small-action" onClick={clear}>
            Clear results
          </button>
        </>
      )}
      {(!state || rows) && (
        <>
          {url ? (
            <a href={url} download="Riverglass-Chicago.html">
              Download offline trip
            </a>
          ) : (
            <button className="check-action" onClick={() => start(true)}>
              <Download size={15} />
              Prepare offline trip
            </button>
          )}
          <p>
            Private HTML file with visits, hotels and route maps. Open in a browser. No live updates.
          </p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
