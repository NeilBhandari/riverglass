import { travelSummary } from './travel.ts'
import { validTravel, type Travel } from '../shared/profile.ts'
import { useState } from 'react'
import { Clock3, ChevronDown } from 'lucide-react'
import { type Timing, validTiming, timingFor } from '../shared/timing.ts'
import { clock } from './hours.ts'
import type { Plan } from './itinerary.ts'
import { ranks, routingSummary, type Routing } from './routePreferences.ts'
import { isPriority, priorities } from '../shared/profile.ts'
import { citywide } from './cityData.ts'
import './planning.css'

const time = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
const short = (n: number) => clock(n).replace(':00 ', ' ')
export function TimeOptions({
  value,
  save,
  day,
  plan,
  travel,
}: {
  value: Timing
  travel?: Travel
  save: (t: Timing, scope: 'day' | 'trip' | 'reset', travel?: Travel, routing?: Routing) => void
  day?: number
  plan?: Plan
}) {
  const [limits, setLimits] = useState<Travel>(travel ?? {})
  const [priority, rank] = useState('')
  const [cap, limit] = useState('')
  const [noDrive, avoid] = useState(false)
  const [stepFree, preferAccess] = useState(false)
  const defaults =
    day && plan ? (plan.days[day]?.timing ?? plan.profile.timing ?? timingFor(plan.profile.pace)) : value
  const change = (key: keyof Travel, val: number | undefined) => {
    const t = { ...limits }
    if (val === undefined) delete t[key]
    else t[key] = val
    setLimits(t)
  }
  const [expanded, open] = useState(false)
  const [scope, setScope] = useState<'day' | 'trip'>(day ? 'day' : 'trip')
  const [start, setStart] = useState(time(value.start)),
    [end, setEnd] = useState(time(value.end))
  const [buffer, setBuffer] = useState(String(value.buffer)),
    [flex, setFlex] = useState(value.flex)
  const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
  const next = { start: minutes(start), end: minutes(end), buffer: Number(buffer), flex }
  const routes = scope === 'trip' && !!plan && !!citywide?.routing?.bus
  const capOK = !routes || !cap || (Number.isInteger(+cap) && +cap >= 1 && +cap <= 180)
  const valid = start && end && buffer && validTiming(next) && validTravel(limits) && capOK
  const load = (v: Timing) => {
    setStart(time(v.start))
    setEnd(time(v.end))
    setBuffer(String(v.buffer))
    setFlex(v.flex)
  }
  return (
    <div className="rhythm">
      <button
        type="button"
        className="time-toggle"
        aria-label="Daily schedule"
        aria-expanded={expanded}
        onClick={() => {
          setLimits(travel ?? {})
          rank(plan?.profile.routeBy ?? '')
          limit(String(plan?.profile.maxWalk ?? ''))
          avoid(!!plan?.profile.noDrive)
          preferAccess(plan?.profile.access === 'Step-free')
          load(defaults)
          setScope(day ? 'day' : 'trip')
          open(!expanded)
        }}
      >
        <Clock3 size={15} />
        <span>
          {!day ? 'Daily schedule · ' : ''}
          {value.end - value.start < 45 ? 'Travel day' : short(value.start) + ' – ' + short(value.end)}
        </span>
        <ChevronDown size={14} />
      </button>
      {!day && travelSummary(travel) && <p className="trip-small">{travelSummary(travel)}</p>}
      {expanded && (
        <div className="plan-box">
          <strong>How should your day flow?</strong>
          {day && plan && (
            <div className="scope-controls">
              <button
                type="button"
                aria-pressed={scope === 'day'}
                onClick={() => {
                  setScope('day')
                  load(defaults)
                }}
              >
                Day {day}
              </button>
              <button
                type="button"
                aria-pressed={scope === 'trip'}
                onClick={() => {
                  setScope('trip')
                  load(plan.profile.timing ?? timingFor(plan.profile.pace))
                }}
              >
                Trip default
              </button>
            </div>
          )}
          <div className="plan-fields">
            <label>
              Start at
              <input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
            </label>
            <label>
              Finish by
              <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
            </label>
            <label>
              Breaks (min)
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={120}
                value={buffer}
                onChange={(e) => setBuffer(e.target.value)}
              />
            </label>
            <label>
              Finish flexibility
              <select value={flex} onChange={(e) => setFlex(Number(e.target.value))}>
                {[0, 15, 30, 60].map((n) => (
                  <option key={n} value={n}>
                    {n ? 'Up to +' + n + ' min' : 'On time'}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {scope === 'trip' ? (
            <details className="travel-options" open={!!travelSummary(travel)}>
              <summary>Arrival, hotel & group</summary>
              <div className="plan-fields">
                {(
                  [
                    ['arrival', 'Arrive in Chicago'],
                    ['departure', 'Leave Chicago'],
                    ['checkIn', 'Check in before plans'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key}>
                    {label}
                    <input
                      type="time"
                      value={limits[key] === undefined ? '' : time(limits[key]!)}
                      onChange={(e) => change(key, e.target.value ? minutes(e.target.value) : undefined)}
                    />
                  </label>
                ))}
                <label>
                  Transfer (min)
                  <input
                    type="number"
                    min={0}
                    max={360}
                    value={limits.transfer ?? ''}
                    placeholder="60"
                    onChange={(e) =>
                      change('transfer', e.target.value === '' ? undefined : +e.target.value)
                    }
                  />
                </label>
                <label>
                  Youngest age
                  <input
                    type="number"
                    min={0}
                    max={120}
                    placeholder="Optional"
                    value={limits.youngest ?? ''}
                    onChange={(e) =>
                      change('youngest', e.target.value === '' ? undefined : +e.target.value)
                    }
                  />
                </label>
              </div>
              <p>
                Chicago time. Leave transfer time after arrival and before departure. An optional hotel
                check-in reserves 30 minutes before exploring on each new stay.
              </p>
              <button type="button" className="text-action" onClick={() => setLimits({})}>
                Clear travel details
              </button>
            </details>
          ) : (
            <p>Choose Trip default to edit arrival, departure, check-in, age or route preferences.</p>
          )}
          {routes && (
            <details className="travel-options">
              <summary>CTA routes & walking {routingSummary(plan!.profile)}</summary>
              <div className="plan-fields">
                <label>
                  Prioritize
                  <select value={priority} onChange={(e) => rank(e.target.value)}>
                    <option value="">Automatic</option>
                    {priorities.map((k) => (
                      <option key={k} value={k}>
                        {ranks[k]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Walk per leg (min)
                  <input
                    type="number"
                    inputMode="numeric"
                    min="1"
                    max="180"
                    placeholder="No limit"
                    value={cap}
                    onChange={(e) => limit(e.target.value)}
                  />
                </label>
              </div>
              <label>
                <input type="checkbox" checked={noDrive} onChange={(e) => avoid(e.target.checked)} />{' '}
                Avoid driving
              </label>
              {(!plan?.profile.access || plan.profile.access === 'Step-free') && (
                <div>
                  <label>
                    <input
                      type="checkbox"
                      checked={stepFree}
                      onChange={(e) => preferAccess(e.target.checked)}
                    />{' '}
                    Use accessible stations and avoid mapped stairs
                  </label>
                </div>
              )}
              <p>
                Uses CTA for automatic routes. Includes walking to, between and from rides. Manually
                chosen routes stay in place unless driving is disabled.
              </p>
            </details>
          )}
          <p>
            {!capOK
              ? 'Choose a walking limit of 1–180 minutes or leave it blank.'
              : valid
                ? 'Chicago time. Breaks are extra time between visits. Fixed appointments stay put.'
                : 'Leave at least an hour in the same day and choose breaks of 0–120 minutes.'}
          </p>
          {scope === 'trip' && day && <p>Days with custom hours keep them.</p>}
          <div className="plan-actions">
            <button
              className="solid-action"
              type="button"
              disabled={!valid}
              onClick={() => {
                save(
                  next,
                  scope,
                  scope === 'trip' ? limits : undefined,
                  routes
                    ? {
                        ...(isPriority(priority) ? { routeBy: priority } : {}),
                        ...(cap ? { maxWalk: Number(cap) } : {}),
                        ...(noDrive ? { noDrive } : {}),
                        ...(stepFree
                          ? { access: 'Step-free' }
                          : plan?.profile.access === 'Step-free'
                            ? { access: undefined }
                            : {}),
                      }
                    : undefined,
                )
                open(false)
              }}
            >
              Apply schedule
            </button>
            {day && plan?.days[day]?.timing && scope === 'day' && (
              <button
                type="button"
                onClick={() => {
                  save(value, 'reset')
                  open(false)
                }}
              >
                Use trip default
              </button>
            )}
            <button type="button" onClick={() => open(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
