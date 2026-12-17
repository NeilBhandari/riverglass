import { relevant, lineToken, stationToken, type Bulletin } from '../shared/alerts.ts'
import { chicagoDate } from '../shared/stay.ts'
import { nowInChicago } from './liveLeg.ts'
import type { Today } from './tripCheck.ts'

// CTA timestamps are local Chicago wall times, without a UTC offset.
export function currentReport(report: Bulletin, now: Date) {
  if (typeof report.asOf !== 'string') return false
  const match = report.asOf.match(/^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):([0-5]\d)/)
  if (!match || match[1] !== chicagoDate(now)) return false
  const age = nowInChicago(now) - Number(match[2]) * 60 - Number(match[3])
  return age >= -1 && age <= 15
}
export function upcoming(today: Today, done: number, report?: Bulletin) {
  return today.connections.flatMap((connection, slot) => {
    const rides = connection?.leg?.rides
    if (!connection || slot < done || !rides?.length) return []
    const services = new Map<string, string>()
    for (const r of rides) {
      services.set(lineToken(r.line), r.vehicle === 'train' ? r.line + ' Line' : r.line.split(' · ')[0])
      if (r.vehicle === 'train')
        for (const name of [r.from, r.to]) services.set(stationToken(name), name + ' station')
    }
    const matches = report ? relevant(report, rides).filter((n) => !n.system) : []
    // A route can show a delay before a matching bulletin appears.
    // Only flag explicit service problems. Ignore normal and unknown status.
    if (report)
      for (const [key, label] of services) {
        if (!key.startsWith('line:')) continue
        const line = key.slice(5),
          status = report.status?.[line]
        if (
          !status ||
          !/\b(?:delays?|delayed|suspended|suspension|rerout\w*|disruption\w*|service change\w*|no service|partially closed|shuttle\w*)\b/i.test(
            status,
          ) ||
          /\bno delays?\b/i.test(status) ||
          matches.some((n) => n.lines.includes(line))
        )
          continue
        matches.push({
          id: 'status-' + line,
          title: label + ' · ' + status,
          text: 'Check current service before boarding.',
          severity: 0,
          lines: [line],
          stations: [],
          system: false,
        })
      }
    const affected = new Set(
      matches.flatMap((n) => [...n.lines.map((k) => 'line:' + k), ...n.stations.map(stationToken)]),
    )
    return [{ slot, connection, matches, services: [...services].filter(([k]) => affected.has(k)) }]
  })
}
export const refreshInterval = 5 * 60_000
// One foreground request covers the day. Never poll once per leg or on every render.
export function monitorDay(
  check: (signal: AbortSignal) => Promise<Bulletin>,
  update: (state: { report?: Bulletin; error?: string; checking?: boolean }) => void,
) {
  let timer: number | undefined,
    controller: AbortController | undefined,
    due = 0,
    closed = false,
    latest: Bulletin | undefined
  function pause() {
    window.clearTimeout(timer)
    controller?.abort()
    controller = undefined
  }
  function schedule() {
    if (closed) return
    window.clearTimeout(timer)
    if (document.hidden || !navigator.onLine) {
      pause()
      update({ error: 'Paused. Checks resume when this tab is visible and online.' })
    } else if (!controller) {
      if (due > Date.now())
        update(
          latest ? { report: latest } : { error: 'The next CTA check is due in under five minutes.' },
        )
      timer = window.setTimeout(run, Math.max(0, due - Date.now()))
    }
  }
  async function run() {
    if (closed || document.hidden || !navigator.onLine || controller) return
    const request = new AbortController()
    controller = request
    due = Date.now() + refreshInterval
    latest = undefined
    update({ checking: true })
    const timeout = window.setTimeout(() => request.abort(), 12000)
    try {
      const report = await check(request.signal)
      if (request === controller && !request.signal.aborted) {
        latest = report
        update({ report })
      } else if (request === controller)
        update({ error: 'CTA check timed out. Retrying in five minutes.' })
    } catch {
      if (request === controller) update({ error: 'CTA unavailable. Retrying in five minutes.' })
    } finally {
      window.clearTimeout(timeout)
      if (request === controller) {
        controller = undefined
        if (!closed) timer = window.setTimeout(run, Math.max(0, due - Date.now()))
      }
    }
  }
  document.addEventListener('visibilitychange', schedule)
  window.addEventListener('online', schedule)
  window.addEventListener('offline', schedule)
  schedule()
  return () => {
    closed = true
    pause()
    document.removeEventListener('visibilitychange', schedule)
    window.removeEventListener('online', schedule)
    window.removeEventListener('offline', schedule)
  }
}
