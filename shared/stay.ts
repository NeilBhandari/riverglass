export const sandboxOrigin = 'http://127.0.0.1:8787'
export const ratesPath = '/api/stays'
export type Stay = { checkin: string; checkout: string; adults: number }
export type Quote = {
  id: string
  name: string
  latitude: number
  longitude: number
  usd: number
  stars?: number
  rating?: number
}
export function chicagoDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  return ['year', 'month', 'day'].map((key) => parts.find((p) => p.type === key)!.value).join('-')
}
export function after(date: string, days: number) {
  const time = Date.parse(date + 'T00:00:00Z')
  const dateValue = new Date(time + days * 86400000)
  const year = dateValue.getUTCFullYear()
  return year >= 1 && year <= 9999 ? dateValue.toISOString().slice(0, 10) : ''
}
export function stayValid(stay: unknown, today = chicagoDate()): stay is Stay {
  if (!stay || typeof stay !== 'object' || Object.keys(stay).length !== 3) return false
  const { checkin, checkout, adults } = stay as Stay
  return (
    [checkin, checkout].every(
      (d) => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && after(d, 0) === d,
    ) &&
    checkin >= today &&
    checkin <= after(today, 365) &&
    checkout > checkin &&
    checkout <= after(checkin, 28) &&
    Number.isInteger(adults) &&
    adults >= 1 &&
    adults <= 4
  )
}
export function initialStay(today = chicagoDate()): Stay {
  return { checkin: after(today, 14), checkout: after(today, 16), adults: 2 }
}
