import { useEffect, useState } from 'react'
import { Radio } from 'lucide-react'
import { chicagoDate } from '../shared/stay.ts'
import { type Bulletin } from '../shared/alerts.ts'
import { clock, nameOf } from './itinerary.ts'
import { currentReport, monitorDay, upcoming } from './monitor.ts'
import { fetchAlerts, hasBackend } from './plannerAI.ts'
import type { Today } from './tripCheck.ts'
import type { DetourRequest } from './detour.ts'

export function DayWatch({
  today,
  done,
  reroute,
}: {
  today: Today
  done: number
  reroute: (r: DetourRequest) => void
}) {
  const [on, enable] = useState(false)
  const [{ report, error, checking }, set] = useState<{
    report?: Bulletin
    error?: string
    checking?: boolean
  }>({})
  const now = new Date()
  const fresh = report && currentReport(report, now)
  const legs = upcoming(today, done, fresh ? report : undefined)
  const date = legs[0]?.connection.date
  const watching = on && hasBackend && !!legs.length
  useEffect(() => {
    if (watching) return monitorDay(fetchAlerts, set)
    set({})
  }, [watching])
  if (!hasBackend || !legs.length) return null
  const affected = legs.filter((l) => l.matches.length)
  const system = fresh ? report.notices.filter((n) => n.system) : []
  const todayOnly = date === chicagoDate(now)
  return (
    <section className="day-watch" aria-label="CTA service watch">
      <button type="button" aria-pressed={on} onClick={() => enable(!on)}>
        <Radio size={16} aria-hidden="true" />
        {on ? 'Stop CTA watch' : 'Watch remaining CTA rides'}
      </button>
      {!on ? (
        <small>
          Checks citywide notices every 5 min while Travel mode is open. No location or itinerary sent.
        </small>
      ) : (
        <>
          <p role="status">
            {error ||
              (checking
                ? 'Checking current service…'
                : fresh
                  ? affected.length
                    ? legs.length === 1
                      ? 'Your remaining connection may be affected.'
                      : affected.length + ' of ' + legs.length + ' connections may be affected.'
                    : 'No line or station matches for the remaining rides.'
                  : 'No recent service report. Check CTA before boarding.')}
          </p>
          {report && (
            <small>
              Chicago Transit Authority · {report.asOf.slice(0, 16).replace('T', ' ')} Chicago time
            </small>
          )}
          {fresh && (
            <>
              {!todayOnly && (
                <p className="trip-warn">Current service only. Check again on your travel date.</p>
              )}
              {system.map((n) => (
                <p key={n.id}>{n.title}</p>
              ))}
              {affected.map(({ slot, connection: c, matches, services }) => (
                <details key={c.key}>
                  <summary>
                    {clock(c.departure)} · To {nameOf({ id: c.to })} · {matches.length}{' '}
                    {matches.length === 1 ? 'notice' : 'notices'}
                  </summary>
                  {matches.map((n) => (
                    <p key={n.id}>
                      <a
                        target="_blank"
                        rel="noopener noreferrer"
                        href={
                          /^\d{1,12}$/.test(n.id)
                            ? 'https://www.transitchicago.com/travel_information/alert_detail.aspx?AlertId=' +
                              n.id
                            : 'https://www.transitchicago.com/alerts/'
                        }
                      >
                        {n.title} ↗
                      </a>{' '}
                      {n.text}
                    </p>
                  ))}
                  <small>
                    Check the direction and travel times. Preview affects this connection only.
                  </small>
                  {services.map(([token, label]) => (
                    <button
                      key={token}
                      onClick={() => reroute({ kind: 'detour', slot, avoid: [token] })}
                    >
                      Preview without {label}
                    </button>
                  ))}
                </details>
              ))}
            </>
          )}
          <a href="https://www.transitchicago.com/alerts/" target="_blank" rel="noopener noreferrer">
            Check CTA directly ↗
          </a>
        </>
      )}
    </section>
  )
}
