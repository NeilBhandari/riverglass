import { useCallback, useEffect, useState } from 'react'
import { ArrowRight, ChevronLeft, MapPin, Navigation, LockKeyhole } from 'lucide-react'
import { getItem } from './discovery.ts'
import { clock, nameOf, type Plan } from './itinerary.ts'
import { useWalking } from './walkClient.ts'
import {
  replacements,
  revise,
  titles,
  type Change,
  type Substitution,
  type Adjustment,
} from './replan.ts'
import { RouteRibbon } from './RouteRibbon.tsx'
import { LiveLeg } from './LiveLeg.tsx'
import { DayWatch } from './DayWatch.tsx'
import type { Today } from './tripCheck.ts'
import type { RouteLeg } from './routeTrack.ts'
import './travelMode.css'
import { newBook, addDay, finishBook } from './offlineGuide.ts'
import { inspectDay } from './tripCheck.ts'

function OfflineDay({ plan, day, today }: Pick<Props, 'plan' | 'day' | 'today'>) {
  const [book, setBook] = useState<ReturnType<typeof newBook>>()
  const [url, setUrl] = useState('')
  const [error, setError] = useState(false)
  useEffect(() => {
    if (!book) return
    let closed = false
    let href = ''
    addDay(book, inspectDay(plan, day, today), today)
      .then(() => finishBook(book))
      .then((value) => {
        if (closed) {
          URL.revokeObjectURL(value)
          return
        }
        href = value
        setUrl(href)
      })
      .catch(() => {
        if (!closed) {
          setError(true)
          setBook(undefined)
        }
      })
    return () => {
      closed = true
      book.abort.abort()
      if (href) URL.revokeObjectURL(href)
    }
  }, [book, plan, day, today])
  return url ? (
    <a className="small-action" href={url} download={'Riverglass-Day-' + day + '.html'}>
      Download offline day
    </a>
  ) : book ? (
    <button className="small-action" onClick={() => setBook(undefined)}>
      Cancel offline map
    </button>
  ) : (
    <button className="small-action" onClick={() => setBook(newBook())}>
      {error ? 'Retry offline day' : 'Prepare offline day'}
    </button>
  )
}

export type Progress = { done: number; change?: Adjustment }
type Props = {
  reroute: (request: import('./detour.ts').DetourRequest) => void
  visible: boolean
  plan: Plan
  day: number
  today: Today
  progress: Progress
  leg?: RouteLeg
  update: (s: Progress | undefined) => void
  show: (id: string) => void
  jump: (fraction: number) => void
  commit: (draft: Plan, message: string) => void
}
function Preview({ props, change, swaps }: { props: Props; change: Adjustment; swaps: Substitution[] }) {
  const { plan, day, today, progress, commit } = props
  const calc = useWalking(
    useCallback(
      () => revise(plan, day, today, progress.done, change, swaps),
      [plan, day, today, progress.done, change, swaps],
    ),
  )
  const { view, changes, issues, note, plan: draft } = calc.value
  if (calc.failed)
    return (
      <button className="small-action" onClick={calc.retry}>
        Retry route check
      </button>
    )
  if (calc.loading) return <p role="status">Checking each connection at the new time…</p>
  return (
    <section aria-label="Replan preview" className="go-preview">
      {view && (
        <div className="go-stats">
          <span>
            Finish
            <b>
              {clock(today.finish)} → {clock(view.finish)}
            </b>
          </span>
          <span>
            Travel
            <b>
              {today.minutes} → {view.minutes} min
            </b>
          </span>
        </div>
      )}
      {changes.map((s, i) => (
        <p key={i}>{s}</p>
      ))}
      {swaps.map((s) => (
        <p key={s.index}>{s.detail}</p>
      ))}
      {note && <p>{note}</p>}
      {issues.map((s, i) => (
        <p className="trip-warn" key={i}>
          {s}
        </p>
      ))}
      {draft ? (
        <>
          <p>Only day {day} changes. Check any bookings before applying.</p>
          <button
            className="solid-action"
            onClick={() => commit(draft, 'Day ' + day + ' updated. Other days are unchanged.')}
          >
            Apply new plan
          </button>
        </>
      ) : (
        <p>Nothing changed. Try a smaller delay, a different route or skip a flexible stop.</p>
      )}
    </section>
  )
}
const empty: Substitution[] = []
function ChangeView({ props, change }: { props: Props; change: Adjustment }) {
  const {
    day,
    today,
    plan,
    progress: { done },
    update,
  } = props
  const { kind } = change
  const [amount, setAmount] = useState(String(change.minutes ?? 30))
  const [show, setShow] = useState(kind !== 'delay' || !!change.minutes)
  const [choices, setChoices] = useState<Substitution[]>()
  const [selected, select] = useState(0)
  const needsSearch = kind === 'indoor' || kind === 'nearby'
  useEffect(() => {
    if (!needsSearch) return
    const abort = new AbortController()
    replacements(plan, day, today, done, kind, abort.signal)
      .then((list) => {
        if (!abort.signal.aborted) setChoices(list)
      })
      .catch(() => {
        if (!abort.signal.aborted) setChoices([])
      })
    return () => abort.abort()
  }, [needsSearch, plan, day, today, done, kind])
  const valid = Number.isInteger(+amount) && +amount >= 1 && +amount < 1440
  return (
    <>
      <h3>{titles[kind]}</h3>
      {change.prompt && <p className="go-quote">{change.prompt}</p>}
      {kind === 'delay' ? (
        <label>
          {change.provider && change.provider + ' · '}Day {day} · Resume after
          <select
            aria-label="Resume after"
            value={done}
            onChange={(e) => update({ done: +e.target.value, change })}
          >
            <option value={0}>Before the first stop</option>
            {today.stops.map(({ stop }, i) => (
              <option key={i} value={i + 1}>
                After {i + 1} · {nameOf(stop)}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p>
          {change.provider && change.provider + ' · '}Day {day} ·{' '}
          {done ? 'After ' + nameOf(today.stops[done - 1].stop) : 'From the start'}
        </p>
      )}
      {kind === 'delay' && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (valid) setShow(true)
          }}
        >
          <label>
            Minutes behind
            <input
              inputMode="numeric"
              type="number"
              min="1"
              max="1439"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value)
                setShow(false)
              }}
            />
          </label>
          {!show && (
            <button className="solid-action" disabled={!valid}>
              Preview delay
            </button>
          )}
        </form>
      )}
      {kind === 'nearby' && !!choices?.length && (
        <label>
          Nearby alternative
          <select value={selected} onChange={(e) => select(+e.target.value)}>
            {choices.map((c, i) => (
              <option key={c.id} value={i}>
                {getItem(c.id).name}
              </option>
            ))}
          </select>
        </label>
      )}
      {needsSearch && !choices ? (
        <p role="status">Looking for places that fit this day…</p>
      ) : (
        show && (
          <Preview
            props={props}
            change={kind === 'delay' ? { ...change, minutes: +amount } : change}
            swaps={
              kind === 'nearby' ? (choices?.slice(selected, selected + 1) ?? empty) : (choices ?? empty)
            }
          />
        )
      )}
      <button className="small-action" onClick={() => update({ done })}>
        Keep original
      </button>
    </>
  )
}
export function TravelMode(props: Props) {
  const {
    today,
    day,
    progress: { done, change },
    update,
    show,
    jump,
    leg,
  } = props
  const current = today.stops[done - 1],
    next = today.stops[done]
  const from = current?.stop ?? today.start,
    to = next?.stop ?? today.end
  const ride = next ? next.leg : today.back
  const departure = current
    ? current.time + current.stop.duration + (current.stop.waitAfter ?? 0)
    : today.timing.start
  const choose = (kind: Change) => update({ done, change: { kind } })
  return (
    <section className="plan-box travel-mode" aria-label="Travel mode">
      <div className="go-head">
        <b>
          <Navigation size={15} /> Travel mode
        </b>
        <button aria-label="Back to itinerary" onClick={() => update(undefined)}>
          <ChevronLeft size={14} />
          Itinerary
        </button>
      </div>
      {change ? (
        <ChangeView key={change.kind + change.prompt} props={props} change={change} />
      ) : (
        <>
          <label>
            Day {day} · Progress
            <select
              aria-label="Last completed stop"
              value={done}
              onChange={(e) => update({ done: +e.target.value })}
            >
              <option value={0}>Before the first stop</option>
              {today.stops.map(({ stop }, i) => (
                <option key={i} value={i + 1}>
                  After {i + 1} · {nameOf(stop)}
                </option>
              ))}
            </select>
          </label>
          {props.visible && <DayWatch today={today} done={done} reroute={props.reroute} />}
          {from && (
            <p>
              From <strong>{nameOf(from)}</strong>
              {to ? ' · leave ' + clock(departure) : ''}
            </p>
          )}
          {to ? (
            <div className="go-next">
              <small>
                {next ? 'Next visit · ' + clock(next.time) : 'Overnight stay'}{' '}
                {next?.stop.locked && <LockKeyhole size={13} />}
              </small>
              <h3>{nameOf(to)}</h3>
              {ride && (
                <p>
                  ~{ride.minutes} min · arrive around {clock(departure + ride.minutes)}
                </p>
              )}
              {from && !ride && <p className="trip-warn">Travel time unknown</p>}
              {leg && (
                <>
                  <button className="solid-action" onClick={() => jump(0)}>
                    Follow this leg <ArrowRight size={15} />
                  </button>
                  {leg.sections.length > 1 && <RouteRibbon sections={leg.sections} seek={jump} />}
                </>
              )}
              {ride?.rides?.map((r, i) => (
                <p key={i}>
                  {r.approach} · {r.line} at {r.board} · {r.from} → {r.to}
                </p>
              ))}
              {ride?.service && <p>{ride.service} · Check live service.</p>}
              {props.visible && leg && (
                <LiveLeg
                  key={day + '-' + done + '-' + departure}
                  day={day}
                  leg={leg}
                  to={to.id}
                  appointment={
                    next?.stop.locked || next?.stop.time !== undefined ? next.time : undefined
                  }
                  plan={props.plan}
                  departure={departure}
                  reroute={props.reroute}
                  avoid={today.connections[done]?.avoid}
                  arrived={next ? () => update({ done: done + 1 }) : undefined}
                  seek={jump}
                  delay={(minutes) => update({ done, change: { kind: 'delay', minutes } })}
                />
              )}
              {next?.hours && <p>{next.hours}</p>}
              {next?.warnings.map((w) => (
                <p className="trip-warn" key={w}>
                  {w}
                </p>
              ))}
              {to.id && (
                <button className="small-action" onClick={() => show(to.id!)}>
                  <MapPin size={13} /> Show on map
                </button>
              )}
              {next && (
                <button className="small-action" onClick={() => update({ done: done + 1 })}>
                  Mark visited →
                </button>
              )}
            </div>
          ) : (
            <p>That’s the last visit on this day.</p>
          )}
          {!!today.stops.length && to && (
            <>
              <strong>Adjust the rest of today</strong>
              <p>Lock reservations in the itinerary to keep their times fixed.</p>
              <div className="go-options">
                {(Object.keys(titles) as Change[]).map((k) => {
                  if (
                    (!next && k !== 'delay' && k !== 'less') ||
                    ((k === 'skip' || k === 'nearby') && next?.stop.locked)
                  )
                    return null
                  return (
                    <button key={k} onClick={() => choose(k)}>
                      {titles[k]}
                    </button>
                  )
                })}
              </div>
            </>
          )}
          <OfflineDay plan={props.plan} day={day} today={today} />
          <p>
            Private offline file includes stops and hotels. Set progress manually. Times are estimates.
            Location sharing is off by default.
          </p>
        </>
      )}
    </section>
  )
}
