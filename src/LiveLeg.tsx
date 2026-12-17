import { useCallback, useState, useEffect, useRef } from 'react'
import { after, chicagoDate } from '../shared/stay.ts'
import { relevant, routeId, stationToken, type Bulletin } from '../shared/alerts.ts'
import { choices, type DetourRequest } from './detour.ts'
import { clock, type Plan } from './itinerary.ts'
import { type RouteLeg } from './routeTrack.ts'
import { fetchAlerts, hasBackend } from './plannerAI.ts'
import { makeTime, matchPosition, nowInChicago } from './liveLeg.ts'
import { getItem, distance } from './discovery.ts'
import { world } from './district.ts'
import { routedIds, walkingLeg, useWalking } from './walkClient.ts'
import { profileRequirements } from './venueInfo.ts'
import type { RideStep } from './walkEngine.ts'

type Reroute = (request: DetourRequest) => void
export function Alerts({
  rides,
  reroute,
  date,
}: {
  rides: RideStep[]
  reroute?: Reroute
  date?: string
}) {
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
  const [open, expand] = useState(false)
  const [selection, select] = useState<string[]>([])
  const [late, delay] = useState('0')
  const items = choices(rides)
  if (rides.some((r) => r.vehicle === 'train')) items.set('doors', 'Require CTA-listed rail entrances')
  const highlighted = new Set(
    matches.flatMap((n) => [...n.lines.map((k) => 'line:' + k), ...n.stations.map(stationToken)]),
  )
  const valid = late !== '' && Number.isInteger(+late) && +late >= 0 && +late < 1440
  return (
    <div className="alert-check">
      {hasBackend && (
        <button className="small-action" disabled={busy} onClick={check}>
          {busy ? 'Checking CTA…' : report ? 'Refresh CTA alerts' : 'Check CTA alerts'}
        </button>
      )}
      {reroute && (
        <button
          type="button"
          className="small-action"
          aria-expanded={open}
          onClick={() => expand(!open)}
        >
          Find a detour
        </button>
      )}
      {open && reroute && (
        <div className="detour-picker" role="group" aria-label="Detour options">
          <b>What should we avoid?</b>
          <p>
            Choose the affected service. A notice may cover a different direction or part of the line.
          </p>
          {[...items].map(([key, label]) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={selection.includes(key)}
                onChange={(e) =>
                  select(e.target.checked ? [...selection, key] : selection.filter((k) => k !== key))
                }
              />
              {label}
              {highlighted.has(key) && <em>Notice</em>}
            </label>
          ))}
          <p>
            Station choices avoid boarding, changing and exiting at stops with that name. Trains can pass
            through. Check elevators and curb access.
          </p>
          <label>
            Minutes behind
            <input
              type="number"
              min="0"
              max="1439"
              inputMode="numeric"
              value={late}
              onChange={(e) => delay(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="solid-action"
            disabled={!valid || !selection.length}
            onClick={() => reroute({ kind: 'detour', avoid: selection, minutes: +late })}
          >
            Preview detour
          </button>
        </div>
      )}
      {failed && <p role="alert">Service alerts are unavailable. Check CTA directly.</p>}
      {report && (
        <div role="status">
          <b>Current service · {report.asOf.slice(0, 16).replace('T', ' ')} Chicago</b>
          {date !== report.asOf.slice(0, 10) && (
            <p>These notices apply now. Recheck on your travel date.</p>
          )}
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

// Find a public starting point near the fix without storing raw coordinates
// or submitting them to a directions service. Let the traveler confirm it.
function nearbyStart(coords: GeolocationCoordinates, to?: string) {
  let meters = 180,
    id = ''
  const point: [number, number] = [coords.longitude, coords.latitude]
  for (const key of routedIds) {
    if (key === to) continue
    const item = getItem(key)
    if (
      !item?.name ||
      Math.abs(item.point[1] - point[1]) > 0.002 ||
      Math.abs(item.point[0] - point[0]) > 0.003
    )
      continue
    const d = distance(point, item.point)
    if (d < meters) {
      meters = d
      id = key
    }
  }
  if (id) return { id, meters: Math.round(meters) }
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
  reroute?: Reroute
  arrived?: () => void
  avoid?: string[]
  leg: RouteLeg
  departure: number
  day: number
  plan: Plan
  to?: string
  seek: (f: number) => void
  delay: (n: number) => void
  appointment?: number
}
function Transfer({
  appointment,
  mode,
  avoid,
  id,
  to,
  at,
  plan,
  date,
}: {
  appointment?: number
  mode?: 'walk'
  avoid?: string[]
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
        walkingLeg(
          id,
          to,
          mode ?? p.routeBy ?? 'fastest',
          date,
          at,
          p.maxWalk,
          profileRequirements(p).access,
          avoid,
        ),
      [id, to, p, date, at, avoid, mode],
    ),
  )
  const next = result.value
  if (result.loading) return <p role="status">Finding another departure…</p>
  if (result.failed) return <button onClick={result.retry}>Retry connection</button>
  if (!next) return <p>No scheduled connection found from here. Check service at the station.</p>
  if (
    (profileRequirements(p).access && next.steps) ||
    (next.walkMinutes ?? (mode === 'walk' ? next.minutes : 0)) >
      (p.maxWalk ?? (p.walking === 'Short walks' ? 10 : Infinity))
  )
    return <p>No match within your walking and access preferences.</p>
  return (
    <div role="status">
      <strong>
        From {getItem(id).name} · {clock(at)}
      </strong>
      <p>
        {next.minutes} min · arrival {clock(at + next.minutes)} ·{' '}
        {next.service || (mode === 'walk' ? 'Walking estimate' : 'Estimate')}
      </p>
      {next.rides?.map((r, i) => (
        <p key={i}>
          {r.approach} · {r.line} at {r.board} · {r.from} → {r.to}
        </p>
      ))}
      {appointment !== undefined && (
        <p className={at + next.minutes > appointment ? 'trip-warn' : ''}>
          {at + next.minutes > appointment
            ? at + next.minutes - appointment + ' min late for '
            : appointment - at - next.minutes + ' min to spare before '}
          {clock(appointment)}
        </p>
      )}
      <p>For this connection only. Your itinerary is unchanged.</p>
    </div>
  )
}
function Missed({
  appointment,
  avoid,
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
        <Transfer
          id={from}
          to={to}
          at={start}
          plan={plan}
          date={date}
          avoid={avoid}
          appointment={appointment}
        />
      )}
    </details>
  )
}
export function LiveLeg(props: Props) {
  const { leg, plan, day, departure, seek } = props
  const rides = leg.sections.flatMap((s) => (s.ride ? [s.ride] : []))
  const [active, start] = useState(false)
  const [pin, show] = useState<ReturnType<typeof matchPosition>>()
  const [near, nearby] = useState<ReturnType<typeof nearbyStart>>()
  const [startAt, confirm] = useState<{ id: string; at: number }>()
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
            tick(new Date())
            if (
              !Number.isFinite(position.coords.latitude) ||
              !Number.isFinite(position.coords.longitude)
            ) {
              stop('Location unavailable. Use the progress selector to follow this route.')
              return
            }
            const match = matchPosition(leg, position.coords, nowInChicago())
            show(match)
            nearby(
              'error' in match && position.coords.accuracy <= 60 && position.coords.accuracy >= 0
                ? nearbyStart(position.coords, props.to)
                : undefined,
            )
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
          nearby(undefined)
          confirm(undefined)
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
  }, [active, leg, props.to])
  useEffect(() => {
    if (!active) {
      nearby(undefined)
      confirm(undefined)
    }
  }, [active])
  useEffect(() => {
    if (!remind) return
    const timer = setInterval(() => tick(new Date()), 15000)
    return () => clearInterval(timer)
  }, [remind])
  const alert = remind && date === current && left <= 5 && left >= -1
  const note = 'Leave for ' + leg.to + (left > 0 ? ' in ' + left + ' min.' : ' now.')
  return (
    <div className="live-leg">
      {!!props.avoid?.length && <p>Detour active. Review or clear it in the itinerary.</p>}
      {rides.length > 0 && <Alerts rides={rides} reroute={props.reroute} date={date} />}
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
            <div role="status">
              <p>{pin.error}</p>
              {pin.rejoin && (
                <>
                  <p>
                    The nearest walking section is about {pin.rejoin.meters} m {pin.rejoin.direction} in
                    a straight line. Check streets and crossings before rejoining.
                  </p>
                  <button className="small-action" onClick={() => seek(pin.rejoin!.fraction)}>
                    Show walking section
                  </button>
                </>
              )}
              {active && near && props.to && date === current && (
                <>
                  <p>
                    Near {getItem(near.id).name} · {near.meters} m straight line. Check the route from
                    there once you arrive.
                  </p>
                  <button
                    className="small-action"
                    onClick={() => confirm({ id: near.id, at: nowInChicago() })}
                  >
                    Check from this place
                  </button>
                  {startAt?.id === near.id && (
                    <Transfer
                      id={near.id}
                      to={props.to}
                      date={date}
                      at={startAt.at}
                      plan={plan}
                      appointment={props.appointment}
                      avoid={props.avoid}
                      mode={plan.profile.transport === 'Walk' ? 'walk' : undefined}
                    />
                  )}
                </>
              )}
            </div>
          ) : (
            <>
              <p>
                {pin.section} · {pin.left} m left
                {pin.eta !== undefined ? ' · estimated arrival ' + clock(pin.eta) : ''}
              </p>
              {pin.warning && <p className="trip-warn">{pin.warning}</p>}
              {pin.eta !== undefined && date === current && props.appointment !== undefined && (
                <p className={pin.eta > props.appointment ? 'trip-warn' : ''}>
                  {pin.eta > props.appointment
                    ? pin.eta - props.appointment + ' min late for '
                    : props.appointment - pin.eta + ' min to spare before '}
                  {clock(props.appointment)}
                </p>
              )}
              {pin.left <= 65 && props.arrived && (
                <button className="small-action" onClick={props.arrived}>
                  I’ve finished this stop
                </button>
              )}
              {pin.fraction < 0.03 && date === current && nowInChicago() > departure && (
                <button className="small-action" onClick={() => props.delay(nowInChicago() - departure)}>
                  Preview leaving now
                </button>
              )}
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
