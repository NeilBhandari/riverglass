import { centers, downtown } from '../shared/areas.ts'
import { reply, readJson } from './http.ts'
import { ratesPath, sandboxOrigin, stayValid, type Quote } from '../shared/stay.ts'

import { askPath } from '../shared/profile.ts'
import { makeAI, type AIEnv } from './ai.ts'
import { makeAlerts } from './alerts.ts'
import { wantsAlerts } from '../shared/alerts.ts'
type Env = AIEnv & { LITEAPI_SANDBOX_KEY?: string }
type ObjectData = Record<string, unknown>
const record = (x: unknown): x is ObjectData => !!x && typeof x === 'object' && !Array.isArray(x)
function score(raw: unknown, max: number) {
  return typeof raw === 'number' && raw > 0 && raw <= max ? raw : undefined
}
function amount(value: unknown) {
  const price = Array.isArray(value) ? value.find((p) => record(p) && p.currency === 'USD') : value
  if (!record(price) || price.currency !== 'USD') return
  return score(price.amount, 1_000_000)
}
// Never return the raw upstream response, offers, booking tokens or payment data.
export function quotes(body: unknown, area?: string): Quote[] | null {
  if (!record(body) || body.error || !Array.isArray(body.data)) return null
  if (!body.data.length) return []
  if (!Array.isArray(body.hotels)) return null
  const totals = new Map<string, number>()
  for (const hit of body.data) {
    if (!record(hit) || typeof hit.hotelId !== 'string' || !Array.isArray(hit.roomTypes)) continue
    for (const offer of hit.roomTypes) {
      if (!record(offer)) continue
      // A public suggested price, if given, takes priority over a lower supplier amount.
      const retail = amount(offer.offerRetailRate)
      const suggested = amount(offer.suggestedSellingPrice)
      if (!retail || (offer.suggestedSellingPrice != null && !suggested)) continue
      const price = Math.max(retail, suggested ?? 0)
      totals.set(hit.hotelId, Math.min(totals.get(hit.hotelId) ?? Infinity, price))
    }
  }
  const output: Quote[] = []
  const [lon, lat] = area ? centers[area] : downtown
  for (const h of body.hotels) {
    if (!record(h)) continue
    const { id, name, latitude, longitude } = h
    if (
      typeof id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(id) ||
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 240
    )
      continue
    if (
      typeof latitude !== 'number' ||
      typeof longitude !== 'number' ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.hypot((latitude - lat) * 111100, (longitude - lon) * 83000) > 1050
    )
      continue
    const usd = totals.get(id)
    if (usd)
      output.push({
        id,
        name,
        latitude,
        longitude,
        usd,
        stars: score(h.stars, 5),
        rating: score(h.rating, 10),
      })
  }
  return output
}
export function makeWorker(send: typeof fetch = fetch, now = Date.now, origin = sandboxOrigin) {
  if (!/^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(origin) || new URL(origin).origin !== origin)
    throw Error('Use a loopback origin.')
  const alerts = makeAlerts(send, now)
  const ai = makeAI(send, now, readJson, reply)
  let next = 0,
    issued = 0,
    busy = false
  return {
    async fetch(request: Request, env: Env) {
      const url = new URL(request.url)
      if (
        url.origin !== origin ||
        request.headers.get('Origin') !== origin ||
        (request.headers.has('CF-Connecting-IP') &&
          request.headers.get('CF-Connecting-IP') !== '127.0.0.1')
      )
        return reply(403, { error: 'local' })
      if (![ratesPath, askPath].includes(url.pathname) || url.search)
        return reply(404, { error: 'route' })
      if (request.method !== 'POST') return reply(405, { error: 'method' })
      if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
        return reply(415, { error: 'json' })
      if (url.pathname === askPath) {
        const body = await readJson(request, 4096).catch(() => null)
        return wantsAlerts(body) ? alerts() : ai(body, env)
      }
      const stay: unknown = await readJson(request).catch(() => null)
      if (!stayValid(stay)) return reply(400, { error: 'stay' })
      const key = env.LITEAPI_SANDBOX_KEY
      if (!key) return reply(503, { error: 'missing' })
      if (typeof key !== 'string' || !/^sand_[a-zA-Z0-9_-]{24,80}$/.test(key))
        return reply(503, { error: 'key' })
      if (issued >= 30) return reply(429, { error: 'budget' })
      if (busy || now() < next) return reply(429, { error: 'wait' })
      const [longitude, latitude] = stay.area ? centers[stay.area] : downtown
      issued++
      busy = true
      next = now() + 2000
      try {
        const upstream = await send('https://api.liteapi.travel/v3.0/hotels/rates', {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(12000),
          headers: { 'X-API-Key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            ...stayFields(stay),
            currency: 'USD',
            guestNationality: 'US',
            sessionId: crypto.randomUUID(),
            latitude,
            longitude,
            radius: 1000,
            limit: 150,
            maxRatesPerHotel: 1,
            includeHotelData: true,
          }),
        })
        if (upstream.status === 429) {
          next = now() + 60000
          return reply(429, { error: 'limited' })
        }
        if (upstream.status === 401 || upstream.status === 403) return reply(503, { error: 'key' })
        if (!upstream.ok) return reply(502, { error: 'provider' })
        const results = quotes(await upstream.json(), stay.area)
        if (!results || JSON.stringify(results).includes(key)) return reply(502, { error: 'provider' })
        return reply(200, { sandbox: true, quotes: results })
      } catch {
        return reply(502, { error: 'provider' })
      } finally {
        busy = false
      }
    },
  }
}
function stayFields({ checkin, checkout, adults }: import('../shared/stay.ts').Stay) {
  return { checkin, checkout, occupancies: [{ adults }] }
}
export default makeWorker()
