import { useState } from 'react'
import { Clock3, ChevronDown } from 'lucide-react'
import { type Timing, validTiming, timingFor } from '../shared/timing.ts'
import { clock } from './hours.ts'
import type { Plan } from './itinerary.ts'
import './planning.css'

const time = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
const short = (n: number) => clock(n).replace(':00 ', ' ')
export function TimeOptions({
  value,
  save,
  day,
  plan,
}: {
  value: Timing
  save: (t: Timing, scope: 'day' | 'trip' | 'reset') => void
  day?: number
  plan?: Plan
}) {
  const [expanded, open] = useState(false)
  const [scope, setScope] = useState<'day' | 'trip'>(day ? 'day' : 'trip')
  const [start, setStart] = useState(time(value.start)),
    [end, setEnd] = useState(time(value.end))
  const [buffer, setBuffer] = useState(String(value.buffer)),
    [flex, setFlex] = useState(value.flex)
  const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
  const next = { start: minutes(start), end: minutes(end), buffer: Number(buffer), flex }
  const valid = start && end && buffer && validTiming(next)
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
          load(value)
          setScope(day ? 'day' : 'trip')
          open(!expanded)
        }}
      >
        <Clock3 size={15} />
        <span>
          {!day ? 'Daily schedule · ' : ''}
          {short(value.start)} – {short(value.end)}
        </span>
        <ChevronDown size={14} />
      </button>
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
                  load(value)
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
          <p>
            {valid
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
                save(next, scope)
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
