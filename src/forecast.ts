import { after, chicagoDate } from '../shared/stay.ts'

// National Weather Service hourly grid for central Chicago, verified through
// /points/41.8781,-87.6298. No user location, trip dates or stop IDs in the request.
export const forecastUrl = 'https://api.weather.gov/gridpoints/LOT/76,73/forecast/hourly'
export type Hour = {
  date: string
  start: number
  temp: number
  rain?: number
  text: string
  risk: boolean
}
type Bulletin = { updated: number; hours: Hour[] }
type Period = {
  startTime?: string
  temperature?: number
  temperatureUnit?: string
  probabilityOfPrecipitation?: { value?: number | null }
  shortForecast?: string
}
export function forecastRange(date: string, now = Date.now()) {
  const start = chicagoDate(new Date(now))
  return !!date && date >= start && date <= after(start, 7)
}
const lifetime = 12 * 3600000
export function parseForecast(raw: unknown, now = Date.now()): Bulletin {
  const props = (raw as { properties?: { updateTime?: string; periods?: Period[] } })?.properties
  const updated = Date.parse(props?.updateTime ?? '')
  if (
    !Number.isFinite(updated) ||
    updated > now + 300000 ||
    now - updated > lifetime ||
    !Array.isArray(props?.periods) ||
    props.periods.length > 200
  )
    throw Error('Forecast unavailable')
  const hours: Hour[] = []
  for (const p of props.periods) {
    // The NWS grid returns Chicago local timestamps including the DST offset.
    const stamp = p?.startTime
    if (
      typeof stamp !== 'string' ||
      !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):00:00-0[56]:00$/.test(stamp) ||
      !(Date.parse(stamp) + 3600000 > now) ||
      typeof p.temperature !== 'number' ||
      !Number.isFinite(p.temperature) ||
      !['F', 'C'].includes(p.temperatureUnit ?? '') ||
      typeof p.shortForecast !== 'string' ||
      !p.shortForecast.trim()
    )
      continue
    const temp = Math.round(p.temperatureUnit === 'F' ? p.temperature : p.temperature * 1.8 + 32)
    const value = p.probabilityOfPrecipitation?.value
    const rain = typeof value === 'number' && value >= 0 && value <= 100 ? Math.round(value) : undefined
    const text = p.shortForecast.trim().slice(0, 90)
    const risk =
      temp <= 25 ||
      temp >= 90 ||
      (rain ?? 0) >= 40 ||
      /thunder|freezing|blizzard|hail|sleet|heavy snow|high wind|tornado/i.test(text) ||
      (rain === undefined && /rain|snow|shower|drizzle/i.test(text))
    hours.push({
      date: stamp.slice(0, 10),
      start: Number(stamp.slice(11, 13)) * 60,
      temp,
      rain,
      text,
      risk,
    })
  }
  if (!hours.length) throw Error('No forecast')
  return { updated, hours }
}
let cached: { until: number; data: Bulletin } | undefined
let pending: Promise<Bulletin> | undefined
export function loadForecast() {
  if (cached && cached.until > Date.now()) return Promise.resolve(cached.data)
  return (pending ??= fetch(forecastUrl, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  })
    .then(async (response) => {
      if (!response.ok) throw Error('Forecast unavailable')
      const data = parseForecast(await response.json())
      cached = { data, until: Math.min(data.updated + lifetime, Date.now() + 900000) }
      return data
    })
    .finally(() => {
      pending = undefined
    }))
}
// Require coverage for the full visit before calling a different slot better.
// Compare both occurrences of a repeated local hour on the fall clock change.
export function conditions(hours: Hour[], at: number, duration: number) {
  const span = hours.filter((h) => h.start < at + duration && h.start + 60 > at)
  const concern = span.filter((h) => h.risk)
  const full =
    new Set(span.map((h) => h.start)).size === Math.ceil((at + duration) / 60) - Math.floor(at / 60)
  const hour = (concern.length ? concern : span).reduce<Hour | undefined>(
    (worst, h) => (!worst || (h.rain ?? 0) > (worst.rain ?? 0) ? h : worst),
    undefined,
  )
  return { hour, clear: full && !concern.length, full }
}
