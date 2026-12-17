import { validTiming, type Timing } from './timing.ts'
import { after } from './stay.ts'
export const askPath = '/api/preferences'
export const interests = [
  'Architecture',
  'Food',
  'Art & museums',
  'Outdoors',
  'Live music',
  'Sports',
  'Shopping',
  'History',
  'River cruises',
  'Romance',
  'Local spots',
  'Family fun',
] as const
export const paces = ['Relaxed', 'Balanced', 'Packed'] as const
export const transport = [
  'Walk',
  'Public transit',
  'Taxi or rideshare',
  'Drive',
  'Bike',
  'Flexible',
] as const
export const walks = ['Short walks', 'Moderate walks', 'Long walks', 'Flexible'] as const
export const priorities = ['fastest', 'cheapest', 'fewest', 'least'] as const
export type Priority = (typeof priorities)[number]
export const isPriority = (value: unknown): value is Priority => priorities.some((p) => p === value)
export const currencies = ['USD', 'CAD', 'GBP', 'EUR', 'AUD', 'INR', 'JPY', 'MXN'] as const
export const topics = [
  'intro',
  'days',
  'start',
  'travelers',
  'budget',
  'scope',
  'interests',
  'pace',
  'travel',
  'hotel',
  'notes',
  'review',
] as const
export type Topic = (typeof topics)[number]
export const periods = [
  'early',
  'middle',
  'late',
  'last',
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const
export type Period = (typeof periods)[number] | number
export function validPeriod(v: unknown): v is Period {
  return (typeof v === 'number' && Number.isSafeInteger(v) && v > 0) || periods.some((x) => x === v)
}
export type Wish = { who?: string; theme: string; searches?: string[]; when?: Period }
export type Travel = {
  arrival?: number
  departure?: number
  checkIn?: number
  transfer?: number
  youngest?: number
}
export function validTravel(value: unknown): value is Travel {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.entries(value).every(
      ([key, v]) =>
        Number.isInteger(v) &&
        v >= 0 &&
        v <=
          (key === 'youngest'
            ? 120
            : key === 'transfer'
              ? 360
              : ['arrival', 'departure', 'checkIn'].includes(key)
                ? 1439
                : -1),
    )
  )
}
export type Trip = {
  routeBy?: Priority
  maxWalk?: number
  noDrive?: boolean
  travel?: Travel
  wishes?: Wish[]
  timing?: Timing
  days?: number
  start?: string
  travelers?: number
  budget?: number | 'Flexible'
  currency?: (typeof currencies)[number]
  flights?: boolean
  lodging?: boolean
  interests?: string[]
  theme?: string
  searches?: string[]
  pace?: (typeof paces)[number]
  transport?: (typeof transport)[number]
  walking?: (typeof walks)[number]
  hotel?: string
  must?: string
  avoid?: string
  diet?: string
  access?: string
  notes?: string
}
export const wordLimit = 600
export function calendarDate(s: string) {
  return /^\d{4}-\d\d-\d\d$/.test(s) && after(s, 0) === s
}
export function validTrip(value: unknown): value is Trip {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  for (const [key, v] of Object.entries(value)) {
    switch (key) {
      case 'travel':
        if (!validTravel(v)) return false
        break
      case 'timing':
        if (!validTiming(v)) return false
        break
      case 'days':
        if (!Number.isSafeInteger(v) || v < 1) return false
        break
      case 'travelers':
        if (!Number.isInteger(v) || v < 1 || v > 30) return false
        break
      case 'budget':
        if (v !== 'Flexible' && !(typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1000000))
          return false
        break
      case 'currency':
        if (!currencies.includes(v)) return false
        break
      case 'flights':
      case 'lodging':
        if (typeof v !== 'boolean') return false
        break
      case 'start':
        if (typeof v !== 'string' || (v !== 'Flexible' && !calendarDate(v))) return false
        break
      case 'wishes':
        if (
          !Array.isArray(v) ||
          !v.length ||
          v.length > 8 ||
          !v.every(
            (w) =>
              w &&
              typeof w === 'object' &&
              !Array.isArray(w) &&
              Object.keys(w).every((k) => ['who', 'theme', 'searches', 'when'].includes(k)) &&
              (!('who' in w) || validSearch(w.who)) &&
              (!('when' in w) || validPeriod(w.when)) &&
              validSearch(w.theme) &&
              (!('searches' in w) ||
                (Array.isArray(w.searches) &&
                  w.searches.length > 0 &&
                  w.searches.length <= 6 &&
                  w.searches.every(validSearch))),
          )
        )
          return false
        break
      case 'theme':
        if (!validSearch(v)) return false
        break
      case 'searches':
        if (!Array.isArray(v) || !v.length || v.length > 6 || !v.every(validSearch)) return false
        break
      case 'interests':
        if (!Array.isArray(v) || !v.length || v.length > 16 || !v.every((x) => plain(x, 65)))
          return false
        break
      case 'pace':
        if (!paces.includes(v)) return false
        break
      case 'routeBy':
        if (!isPriority(v)) return false
        break
      case 'maxWalk':
        if (!Number.isInteger(v) || v < 1 || v > 180) return false
        break
      case 'noDrive':
        if (typeof v !== 'boolean') return false
        break
      case 'transport':
        if (!transport.includes(v)) return false
        break
      case 'walking':
        if (!walks.includes(v)) return false
        break
      case 'notes':
      case 'must':
      case 'avoid':
      case 'access':
      case 'diet':
      case 'hotel':
        if (!plain(v, wordLimit)) return false
        break
      default:
        return false
    }
  }
  const trip = value as Trip
  if (trip.searches && !trip.theme) return false
  if (trip.start && trip.start !== 'Flexible' && trip.days && !after(trip.start, trip.days - 1))
    return false
  return true
}
export function validSearch(v: unknown): v is string {
  return (
    typeof v === 'string' &&
    v.length <= 60 &&
    /^[\p{L}\d][\p{L}\d &'’.-]*$/u.test(v) &&
    /\p{L}/u.test(v) &&
    !sensitive(v)
  )
}
function plain(v: unknown, max: number) {
  return (
    typeof v === 'string' &&
    v.trim().length > 0 &&
    v.length <= max &&
    !/[<>]/.test(v) &&
    !Array.from(v).some((c) => c.charCodeAt(0) < 9)
  )
}
export function validRequest(v: unknown): v is { text: string; topic: Topic; today: string } {
  if (!v || typeof v !== 'object' || Object.keys(v).length !== 3) return false
  const { text, topic, today } = v as { text: string; topic: Topic; today: string }
  return (
    plain(text, wordLimit) &&
    topics.includes(topic) &&
    topic !== 'notes' &&
    typeof today === 'string' &&
    calendarDate(today)
  )
}
export const sensitive = (text: string) =>
  /gsk_|\bapi[ _-]?key\b|[a-z0-9_-]{36,}|@|https?:|\d[\s().-]*\d[\s().-]*\d(?:[\s().-]*\d){7}|\b(?:passport|phone|address|allerg\w*|wheelchair|disability|medical|diagnos\w*|medication|password|email|gluten|lactose|dietary|vegan|vegetarian|halal|kosher|step.free|(?:no|avoid) stairs|accessible|mobility)\b/i.test(
    text,
  )
