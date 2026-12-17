import { useCallback, useState, useEffect, useRef } from 'react'
import { after, chicagoDate } from '../shared/stay.ts'
import { relevant, routeId, type Bulletin } from '../shared/alerts.ts'
import { clock, type Plan } from './itinerary.ts'
import { type RouteLeg } from './routeTrack.ts'
import { fetchAlerts, hasBackend } from './plannerAI.ts'
import { makeTime, matchPosition, nowInChicago } from './liveLeg.ts'
import { getItem, distance } from './discovery.ts'
import { world } from './district.ts'
import { routedIds, walkingLeg, useWalking } from './walkClient.ts'
import { profileRequirements } from './venueInfo.ts'
import type { RideStep } from './walkEngine.ts'

export function Alerts({ rides }: { rides: RideStep[] }) {
  const [report, set] = useState<Bulletin>()
  const [busy, wait] = useState(false)
  const [failed, fail] = useState(false)
  const controller = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => controller.current?.abort(), [])
  async function check() {
    const ctrl = new AbortController()
    controller.current = ctrl
    const timer = setTimeout(() => ctrl.abort(), 12000)
    wait(true)
    fail(false)
    set(undefined)
    try {
      const value = await fetchAlerts(ctrl.signal)
      if (!ctrl.signal.aborted) set(value)
    } catch {
      fail(true)
    } finally {
      clearTimeout(timer)
      wait(false)
    }
  }
  const matches = report ? relevant(report, rides) : []
  return (
    <div className="alert-check">
      {hasBackend && (
        <button className="small-action" disabled={busy} onClick={check}>
          {busy ? 'Checking CTA…' : report ? 'Refresh CTA alerts' : 'Check CTA alerts'}
        </button>
      )}
      {failed && <p role="alert">Service alerts are unavailable. Check CTA directly.</p>}
      {report && (
        <div role="status">
          <b>Current service · {report.asOf.slice(0, 16).replace('T', ' ')} Chicago</b>
          {Array.from(new Set(rides.map((r) => r.line))).map((l) => (
            <p key={l}>
              {l} · {report.status[routeId(l)] ?? 'Status unknown'}
            </p>
          ))}
          <p>
            {matches.length
              ? matches.length + ' matching notices. Check direction and station.'
              : 'No matching notices returned. Confirm before boarding.'}
          </p>
          {matches.map((m) => (
            <details key={m.id}>
              <summary>{m.title}</summary>
              <p>{m.text}</p>
              <a
                target="_blank"
                rel="noopener noreferrer"
                href={
                  'https://www.transitchicago.com/travel_information/alert_detail.aspx?AlertId=' + m.id
                }
              >
                Official notice ↗
              </a>
            </details>
          ))}
          <p>
            Data provided by Chicago Transit Authority. Current notices do not change scheduled
            estimates.
          </p>
        </div>
      )}
      <a target="_blank" rel="noopener noreferrer" href="https://www.transitchicago.com/alerts/">
        All CTA alerts ↗
      </a>
    </div>
  )
}

function stationAt(leg: RouteLeg, index: number) {
  const point = world(leg.points[index])
  let best = 145,
    id = ''
  for (const key of routedIds) {
    if (!key.startsWith('station/')) continue
    const stop = getItem(key)
    if (!stop) continue
    const m = distance(point, stop.point)
    if (m < best) {
      best = m
      id = key
    }
  }
  return id
}
type Props = {
  leg: RouteLeg
  departure: number
  day: number
  plan: Plan
  to?: string
  seek: (f: number) => void
  delay: (n: number) => void
}
function Transfer({
  id,
  to,
  at,
  plan,
  date,
}: {
  id: string
  to: string
  at: number
  plan: Plan
  date: string
}) {
  const p = plan.profile
  const result = useWalking(
    useCallback(
      () =>
        walkingLeg(id, to, p.routeBy ?? 'fastest', date, at, p.maxWalk, profileRequirements(p).access),
      [id, to, p, date, at],
    ),
  )
  const next = result.value
  if (result.loading) return <p role="status">Finding another departure…</p>
  if (result.failed) return <button onClick={result.retry}>Retry connection</button>
  if (!next) return <p>No scheduled connection found from here. Check service at the station.</p>
  return (
    <div role="status">
      <strong>
        From {getItem(id).name} · {clock(at)}
      </strong>
      <p>
        {next.minutes} min · arrival {clock(at + next.minutes)} · {next.service || 'Estimate'}
      </p>
      {next.rides?.map((r, i) => (
        <p key={i}>
          {r.approach} · {r.line} at {r.board} · {r.from} → {r.to}
        </p>
      ))}
      <p>For this connection only. Your itinerary is unchanged.</p>
    </div>
  )
}
function Missed({
  leg,
  plan,
  date,
  departure,
  delay,
  to,
}: { date: string } & Omit<Props, 'day' | 'seek'>) {
  const [time, set] = useState(makeTime(Math.min(1439, departure + 15)))
  const [from, choose] = useState('')
  const [start, check] = useState<number>()
  const stations = new Set(
    leg.sections
      .filter((s) => s.ride)
      .map((s) => stationAt(leg, s.start))
      .filter(Boolean),
  )
  const [h, m] = time.split(':').map(Number),
    at = h * 60 + m
  return (
    <details className="missed">
      <summary>Missed a connection?</summary>
      {to && !!stations.size ? (
        <label>
          Depart from
          <select
            value={from}
            onChange={(e) => {
              choose(e.target.value)
              check(undefined)
            }}
          >
            <option value="">Original start · {leg.from}</option>
            {[...stations].map((id) => (
              <option value={id} key={id}>
                Near boarding · {getItem(id).name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p>Recheck from {leg.from}. For an intermediate stop, check local service.</p>
      )}
      <label>
        New departure
        <input
          type="time"
          value={time}
          onChange={(e) => {
            set(e.target.value)
            check(undefined)
          }}
        />
      </label>
      <button
        className="small-action"
        disabled={!(at > departure && at < 1440)}
        onClick={() => (from ? check(at) : delay(at - departure))}
      >
        {from ? 'Find next connection' : 'Replan from here'}
      </button>
      {start !== undefined && from && to && (
        <Transfer id={from} to={to} at={start} plan={plan} date={date} />
      )}
    </details>
  )
}
export function LiveLeg(props: Props) {
  const { leg, plan, day, departure, seek } = props
  const rides = leg.sections.flatMap((s) => (s.ride ? [s.ride] : []))
  const [active, start] = useState(false)
  const [pin, show] = useState<ReturnType<typeof matchPosition>>()
  const [remind, enable] = useState(false)
  const [now, tick] = useState(() => new Date())
  const date =
    plan.profile.start && plan.profile.start !== 'Flexible' ? after(plan.profile.start, day - 1) : ''
  const left = departure - nowInChicago(now)
  const current = chicagoDate(now)
  useEffect(() => {
    if (!active) return
    const gps = navigator.geolocation
    let last = 0,
      closed = false,
      watch: number | undefined,
      timer: number | undefined,
      loss: number | undefined
    function stop(message: string) {
      if (closed) return
      closed = true
      show({ error: message })
      start(false)
    }
    function hide() {
      if (document.hidden) stop('Location paused while the page was hidden.')
    }
    document.addEventListener('visibilitychange', hide)
    try {
      watch = gps.watchPosition(
        (position) => {
          if (closed) return
          window.clearTimeout(loss)
          loss = undefined
          window.clearTimeout(timer)
          const refresh = () => {
            if (closed) return
            last = Date.now()
            show(matchPosition(leg, position.coords, nowInChicago()))
          }
          const wait = 4000 - (Date.now() - last)
          if (wait > 0) timer = window.setTimeout(refresh, wait)
          else refresh()
        },
        (error) => {
          if (closed) return
          const unavailable = 'Location unavailable. Use the progress selector to follow this route.'
          if (error.code !== 2) return stop(unavailable)
          // A temporary loss of signal can be followed by a valid fix from the
          // same watch. Do not discard that reading or keep showing an old pin.
          window.clearTimeout(timer)
          show({ error: 'Waiting for a better location signal…' })
          loss ??= window.setTimeout(() => stop(unavailable), 15000)
        },
        { enableHighAccuracy: false, maximumAge: 0, timeout: 15000 },
      )
    } catch {
      stop('Location unavailable in this browser.')
    }
    return () => {
      closed = true
      window.clearTimeout(timer)
      window.clearTimeout(loss)
      if (watch !== undefined) gps.clearWatch(watch)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [active, leg])
  useEffect(() => {
    if (!remind) return
    const timer = setInterval(() => tick(new Date()), 15000)
    return () => clearInterval(timer)
  }, [remind])
  const alert = remind && date === current && left <= 5 && left >= -1
  const note = 'Leave for ' + leg.to + (left > 0 ? ' in ' + left + ' min.' : ' now.')
  return (
    <div className="live-leg">
      {rides.length > 0 && <Alerts rides={rides} />}
      <details
        onToggle={(e) => {
          if (!e.currentTarget.open) {
            start(false)
            show(undefined)
          }
        }}
      >
        <summary>Location &amp; reminders</summary>
        <p>
          Optional. Your browser checks location while this panel is open. Riverglass keeps it on this
          device and clears it when you stop.
        </p>
        <button
          className="small-action"
          aria-pressed={active}
          onClick={() => {
            show(undefined)
            start(!active)
          }}
        >
          {active ? 'Stop location' : 'Use my location'}
        </button>
        {active && !pin && <p role="status">Finding your position…</p>}
        {pin &&
          ('error' in pin ? (
            <p>{pin.error}</p>
          ) : (
            <>
              <p>
                {pin.section} · {pin.left} m left
                {pin.eta !== undefined ? ' · estimated arrival ' + clock(pin.eta) : ''}
              </p>
              {pin.warning && <p className="trip-warn">{pin.warning}</p>}
              <p>Approximate position on this route. Transit times follow the timetable.</p>
              <button className="small-action" onClick={() => seek(pin.fraction)}>
                Jump to my position
              </button>
            </>
          ))}
        {date === current && left >= -1 ? (
          <>
            <button
              aria-pressed={remind}
              className="small-action"
              onClick={() => {
                tick(new Date())
                enable(!remind)
              }}
            >
              {remind ? 'Cancel reminder' : 'Remind me 5 min before leaving'}
            </button>
            {remind && (
              <p>
                In-app reminder while this leg is open. Departure at {clock(departure)} Chicago time.
              </p>
            )}
          </>
        ) : (
          <p>Departure reminders are available on your trip date before departure.</p>
        )}
      </details>
      {alert && (
        <p role="alert" className="travel-reminder">
          {note}
        </p>
      )}
      {remind && !alert && (left < -1 || current !== date) && (
        <p role="status">Your planned departure has passed.</p>
      )}
      {rides.length > 0 && <Missed {...props} date={date} />}
    </div>
  )
}
