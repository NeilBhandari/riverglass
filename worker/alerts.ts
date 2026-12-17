import { reply, readJson } from './http.ts'
import type { Bulletin, Notice } from '../shared/alerts.ts'

const root = 'https://www.transitchicago.com/api/1.0/'
const object = (x: unknown): Record<string, unknown> =>
  x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {}
const rows = (x: unknown) => (x == null ? [] : Array.isArray(x) ? x : [x])
const text = (s: unknown, n = 120) =>
  typeof s === 'string'
    ? s
        .replace(/<[^>]*>/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, n)
    : ''
function valid(data: Record<string, unknown>) {
  const errors = rows(data.ErrorCode)
  return (
    errors.length > 0 &&
    errors.every((n) => String(n) === '0') &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(text(data.TimeStamp))
  )
}
export function normalize(alerts: unknown, routes: unknown): Bulletin {
  const feed = object(object(alerts).CTAAlerts),
    lines = object(object(routes).CTARoutes)
  if (!valid(feed) || !valid(lines) || !lines.RouteInfo || !Object.hasOwn(feed, 'Alert'))
    throw Error('Missing CTA feed')
  const status: Record<string, string> = {}
  for (const raw of rows(lines.RouteInfo)) {
    const r = object(raw),
      id = text(r.ServiceId)
    if (/^[a-z0-9]{1,8}$/i.test(id) && text(r.RouteStatus)) status[id] = text(r.RouteStatus)
  }
  if (!Object.keys(status).length) throw Error('Missing route status')
  const notices: Notice[] = []
  for (const row of rows(feed.Alert)) {
    const a = object(row),
      id = String(a.AlertId ?? a.AlertID),
      title = text(a.Headline)
    if (!/^\d{1,12}$/.test(id) || !title) continue
    const services = rows(object(a.ImpactedService).Service).map(object)
    const item: Notice = {
      id,
      title,
      text: text(a.ShortDescription, 360),
      severity: Number(a.SeverityScore) || 0,
      lines: [],
      stations: [],
      system: false,
    }
    for (const s of services) {
      if (s.ServiceType === 'T') item.stations.push(text(s.ServiceName))
      if (s.ServiceType === 'X') item.system = true
      if (s.ServiceType === 'B' || s.ServiceType === 'R') item.lines.push(text(s.ServiceId))
    }
    notices.push(item)
  }
  return { asOf: text(feed.TimeStamp, 19), notices, status }
}
// The upstream request is always citywide. It never contains a route, trip, IP,
// location or API key. Coalesce simultaneous reads, including failed attempts.
export function makeAlerts(send: typeof fetch, now = Date.now) {
  let expires = 0
  let shared: Promise<Bulletin | undefined> | undefined
  const download = async (file: string) => {
    const res = await send(root + file, {
      signal: AbortSignal.timeout(7000),
      redirect: 'error',
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) throw Error('CTA unavailable')
    return readJson(res, 512 * 1024)
  }
  return async () => {
    if (!shared || expires <= now()) {
      expires = now() + 120000
      shared = Promise.all([
        download('alerts.aspx?activeonly=true&outputType=JSON'),
        download('routes.aspx?outputType=JSON'),
      ])
        .then(([a, b]) => normalize(a, b))
        .catch(() => undefined)
    }
    const data = await shared
    return data ? reply(200, data) : reply(503, { error: 'alerts unavailable' })
  }
}
