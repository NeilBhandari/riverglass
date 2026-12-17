import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CloudSun, Utensils, ChevronDown } from 'lucide-react'
import { after, chicagoDate } from '../shared/stay.ts'
import {
  betterTime,
  dining,
  findIdeas,
  inside,
  meals,
  outside,
  previewDay,
  type Choice,
  type Slot,
  type Today,
} from './dayIdeas.ts'
import { getItem, type Item } from './discovery.ts'
import { conditions, forecastRange, loadForecast, type Hour } from './forecast.ts'
import { clock, nameOf, schedule, type Plan } from './itinerary.ts'
import { fit, visitHours, weekday } from './hours.ts'
import { fact } from './theme.ts'
import { useWalking } from './walkClient.ts'

type Props = {
  plan: Plan
  day: number
  today: Today
  commit: (next: Plan, message: string) => void
}
function Reservation({
  item,
  time,
  duration,
  plan,
  day,
}: {
  item: Item
  time: number
  duration: number
  plan: Plan
  day: number
}) {
  const info = fact(item)
  const site = info?.site || item.place?.site
  const dow = weekday(plan.profile.start, day)
  const open = visitHours(item.id, dow, plan.profile, true, day)
  const group = plan.profile.travelers
  return (
    <>
      <p>
        {open && fit(open, time, duration) !== time ? 'Outside listed service hours. ' : ''}
        {info?.booking ||
          (group && group >= 6
            ? 'Ask about seating for your group of ' + group + '.'
            : 'Check table availability and kitchen hours.')}{' '}
        {plan.profile.diet && 'Confirm dietary needs directly. '}
        {site && /^https:\/\//i.test(site) && (
          <a href={site} target="_blank" rel="noopener noreferrer">
            Venue website ↗
          </a>
        )}
      </p>
    </>
  )
}
function CheckChange({
  choice,
  back,
  plan,
  day,
  today,
  commit,
}: Props & { choice: Choice; back: () => void }) {
  const next = useMemo(() => previewDay(plan, day, choice), [plan, day, choice])
  const { value, loading, failed, retry } = useWalking(
    useCallback(() => schedule(next ?? plan, day), [next, plan, day]),
  )
  const item = getItem(choice.id)
  const row = value.stops[choice.index]
  const previous = today.stops[choice.index]?.stop
  const blocked =
    !next ||
    value.late ||
    value.missing > 0 ||
    value.conflict ||
    value.stops.some((s) => s.warnings.length)
  const shifted = value.stops.filter(
    (s, i) =>
      i !== choice.index && today.stops[i - (choice.meal && i > choice.index ? 1 : 0)]?.time !== s.time,
  )
  const title = choice.meal
    ? 'Add ' + choice.meal.toLowerCase()
    : choice.move
      ? 'Change time'
      : 'Swap stop'
  return (
    <div role="status">
      <strong>
        {item.name} · {clock(choice.time)}
      </strong>
      <p>
        {!choice.meal && !choice.move && 'Replaces ' + nameOf(previous) + '. '}
        {choice.detail}
      </p>
      {!choice.meal && !choice.move && previous?.price !== undefined && (
        <p>The original price will be removed.</p>
      )}
      {dining(item) && (
        <Reservation {...{ item, plan, day }} time={choice.time} duration={choice.duration} />
      )}
      {loading ? (
        <p>Checking new travel times…</p>
      ) : failed ? (
        <button className="small-action" onClick={retry}>
          Retry route check
        </button>
      ) : blocked ? (
        <p className="trip-warn">
          {value.missing
            ? 'I couldn’t verify every route.'
            : row?.warnings[0] ||
              value.stops.find((s) => s.warnings.length)?.warnings[0] ||
              'This would run past your finish window.'}{' '}
          Try a different option or adjust the day.
        </p>
      ) : (
        <>
          <p>
            {value.minutes} min travel · Finish around {clock(value.finish)}
            {shifted.map((s) => (
              <span key={value.stops.indexOf(s)}>
                <br />
                {nameOf(s.stop)} moves to {clock(s.time)}
              </span>
            ))}
          </p>
          <button
            type="button"
            className="solid-action"
            onClick={() => next && commit(next, 'Updated day ' + day + '. You can undo this change.')}
          >
            {title}
          </button>
        </>
      )}
      <button className="small-action" type="button" onClick={back}>
        Back to options
      </button>
    </div>
  )
}

function Ideas({
  slots,
  choose,
  plan,
  day,
  today,
}: { slots: Slot[]; choose: (choice: Choice) => void } & Props) {
  const [rows, setRows] = useState<Choice[]>()
  useEffect(() => {
    const controller = new AbortController()
    setRows(undefined)
    findIdeas(plan, day, today, slots, controller.signal).then((results) => {
      if (!controller.signal.aborted) setRows(results)
    })
    return () => controller.abort()
  }, [slots, plan, day, today])
  return (
    <div className="day-picks" role="status">
      {!rows ? (
        <p>Looking nearby…</p>
      ) : !rows.length ? (
        <p>I couldn’t find a nearby match for this time and your preferences.</p>
      ) : (
        rows.map((row) => (
          <button key={row.id} onClick={() => choose(row)}>
            <strong>
              {getItem(row.id).name} · {clock(row.time)}
            </strong>
            <span>{row.detail}</span>
          </button>
        ))
      )}
    </div>
  )
}

function reading(h: Hour) {
  return h.temp + '°F · ' + h.text + (h.rain === undefined ? '' : ' · ' + h.rain + '% precip.')
}

function Forecast({ date, report }: { date: string; report: (hours: Hour[]) => void }) {
  const [status, setStatus] = useState('')
  const [attempt, again] = useState(0)
  useEffect(() => {
    if (!forecastRange(date)) return
    let active = true
    setStatus('Checking Chicago’s hourly forecast…')
    loadForecast()
      .then(({ updated, hours }) => {
        if (!active) return
        const now = date === chicagoDate() ? localMinute() : -1
        const rows = hours.filter((h) => h.date === date && h.start + 60 > now)
        report(rows)
        setStatus(
          rows.length
            ? 'Updated ' +
                new Date(updated).toLocaleString('en-US', {
                  timeZone: 'America/Chicago',
                  weekday: 'short',
                  hour: 'numeric',
                  minute: '2-digit',
                }) +
                ' Chicago time.'
            : 'No hourly forecast for this day yet.',
        )
      })
      .catch(() => {
        if (active) setStatus('Forecast unavailable. You can still plan indoors.')
      })
    return () => {
      active = false
    }
  }, [date, report, attempt])
  return (
    <p>
      {!date
        ? 'Choose trip dates for hourly weather.'
        : !forecastRange(date)
          ? 'This date is outside the hourly forecast.'
          : status}{' '}
      <a
        href="https://forecast.weather.gov/MapClick.php?lat=41.8781&lon=-87.6298"
        target="_blank"
        rel="noopener noreferrer"
      >
        NWS · Central Chicago ↗
      </a>
      {status.startsWith('Forecast unavailable') && (
        <button className="small-action" onClick={() => again((n) => n + 1)}>
          Retry
        </button>
      )}
    </p>
  )
}
function localMinute() {
  const [h, m] = new Date()
    .toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'America/Chicago',
    })
    .split(':')
  return Number(h) * 60 + Number(m)
}

export function DayTools(
  props: Props & { otherOpen: boolean; onOpen: () => void; onTravel: () => void },
) {
  const { plan, day, today } = props
  const [tab, setTab] = useState<'Weather' | 'Meals'>()
  const [search, setSearch] = useState<{ key: string; slots: Slot[] }>()
  const [choice, setChoice] = useState<Choice>()
  const [hours, setHours] = useState<Hour[]>([])
  const controls = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (tab) controls.current?.scrollIntoView({ block: 'start' })
  }, [choice, tab])
  useEffect(() => {
    setTab(undefined)
    setChoice(undefined)
    setSearch(undefined)
    setHours([])
  }, [plan])
  useEffect(() => {
    if (props.otherOpen) setTab(undefined)
  }, [props.otherOpen])
  const date =
    plan.profile.start && plan.profile.start !== 'Flexible' ? after(plan.profile.start, day - 1) : ''
  const mealPlan = useMemo(() => (tab === 'Meals' ? meals(today) : undefined), [tab, today])
  const forecast = hours.filter((h) => h.start < today.timing.end && h.start + 60 > today.timing.start)
  const atRisk = forecast.filter((h) => h.risk)
  function toggle(label: typeof tab) {
    props.onOpen()
    setSearch(undefined)
    setChoice(undefined)
    setTab(label === tab ? undefined : label)
    if (label === 'Weather') setHours([])
  }
  function options(key: string, label: string, slots: Slot[]) {
    const active = search?.key === key
    return (
      <>
        <button
          className="small-action"
          aria-expanded={active}
          onClick={() => setSearch(active ? undefined : { key, slots })}
        >
          {active ? 'Hide ideas' : label}
        </button>
        {active && <Ideas {...props} slots={search.slots} choose={setChoice} />}
      </>
    )
  }
  return (
    <>
      <div className="day-tools" ref={controls}>
        <button className="go-open" onClick={props.onTravel}>
          Travel mode
        </button>
        {(['Weather', 'Meals'] as const).map((label) => (
          <button key={label} aria-expanded={tab === label} onClick={() => toggle(label)}>
            {label === 'Weather' ? <CloudSun size={16} /> : <Utensils size={15} />}
            {label}
            <ChevronDown size={14} />
          </button>
        ))}
      </div>
      {tab && (
        <div className="plan-box day-advice" aria-label={tab + ' for day ' + day}>
          {choice ? (
            <CheckChange {...props} choice={choice} back={() => setChoice(undefined)} />
          ) : tab === 'Weather' ? (
            <>
              <strong>Weather & indoor options</strong>
              <Forecast date={date} report={setHours} />
              {forecast.length > 0 && (
                <div className="forecast-strip">
                  {[
                    ...new Set([
                      forecast[0],
                      atRisk[0] ?? forecast[Math.floor(forecast.length / 2)],
                      forecast.at(-1)!,
                    ]),
                  ]
                    .sort((a, b) => a.start - b.start)
                    .map((h, i) => (
                      <div key={i} data-concern={h.risk}>
                        <b>
                          {clock(h.start)} · {h.temp}°F
                        </b>
                        <span>{h.text}</span>
                        {h.rain !== undefined && <span>{h.rain}% precip.</span>}
                      </div>
                    ))}
                </div>
              )}
              {!today.stops.length && <p>Add a stop to compare times and indoor alternatives.</p>}
              {today.stops.map(({ stop, time }, index) => {
                const item = stop.id ? getItem(stop.id) : undefined
                const { hour, full } = conditions(hours, time, stop.duration)
                const exposed = item && outside(item)
                const better =
                  exposed && hour?.risk
                    ? betterTime(
                        plan,
                        day,
                        today,
                        index,
                        hours,
                        date === chicagoDate() ? localMinute() : 0,
                      )
                    : undefined
                const slot = { time, index, duration: stop.duration }
                return (
                  <div className="day-check" key={index}>
                    <b>
                      {nameOf(stop)} · {clock(time)}
                    </b>
                    {hour && (
                      <p>
                        {reading(hour)}
                        {!full ? ' · Partial forecast' : ''}
                      </p>
                    )}
                    {!hour && hours.length > 0 && <p>No forecast for this time.</p>}
                    {exposed && hour?.risk && (
                      <p className="trip-warn">Outdoor plans may be affected.</p>
                    )}
                    {stop.locked ? (
                      <p>Locked visit · Keep this booking.</p>
                    ) : (
                      item &&
                      !inside(item) && (
                        <>
                          {better !== undefined && (
                            <button
                              className="small-action"
                              onClick={() =>
                                setChoice({
                                  ...slot,
                                  id: item.id,
                                  move: true,
                                  time: better,
                                  detail: 'A milder window for the full visit.',
                                })
                              }
                            >
                              Try {clock(better)}
                            </button>
                          )}
                          {options(String(index), 'Indoor alternatives', [slot])}
                        </>
                      )
                    )}
                  </div>
                )
              })}
              <p>
                Indoor suggestions use venue types or listed seating. Confirm access before visiting.
              </p>
            </>
          ) : (
            mealPlan && (
              <>
                <strong>Meals & reservations</strong>
                {mealPlan.bookings.map(({ item, index, time, duration }) => (
                  <div className="day-check" key={index}>
                    <b>
                      {item.name} · {clock(time)}
                    </b>
                    <Reservation {...{ item, time, duration, plan, day }} />
                  </div>
                ))}
                {mealPlan.gaps.map(({ name, slots }) => (
                  <div className="day-check" key={name}>
                    <b>{name}</b>
                    {slots.length ? (
                      options(name, 'Find ' + name.toLowerCase(), slots)
                    ) : (
                      <p>No room between visits. Shorten a stop or adjust the day.</p>
                    )}
                  </div>
                ))}
                {!mealPlan.gaps.length && !mealPlan.bookings.length && (
                  <p>No meal window fits these hours.</p>
                )}
                <p>
                  Preview a place to check the route. Confirm menus and reservations with the venue. No
                  booking is made here.
                </p>
              </>
            )
          )}
        </div>
      )}
    </>
  )
}
