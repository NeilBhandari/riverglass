import { paces, sensitive, type Trip } from './profile.ts'

export const flags = [
  'closed',
  'booking',
  'overrun',
  'travel',
  'walking',
  'repeat',
  'reorder',
  'break',
  'budget',
  'forecast',
  'unpriced',
  'hours',
  'flexible',
  'empty',
  'balanced',
] as const
export type Flag = (typeof flags)[number]
export type ReviewRequest = {
  checked?: { days: number; flagged: number; walking: number }
  review: true
  days: number
  stops: number
  travel: number
  buffer: number
  pace: NonNullable<Trip['pace']>
  flags: Flag[]
}
export type ReviewAdvice = { focus: Flag; advice: string }
const metric = (n: number, max: number) => Number.isSafeInteger(n) && n >= 0 && n <= max
export function reviewRequest(body: unknown): body is ReviewRequest {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).length !== ('checked' in body ? 8 : 7)
  )
    return false
  const r = body as ReviewRequest
  return (
    r.review === true &&
    (!('checked' in r) ||
      (!!r.checked &&
        typeof r.checked === 'object' &&
        Object.keys(r.checked).length === 3 &&
        metric(r.checked.days, r.days) &&
        r.checked.days > 0 &&
        metric(r.checked.flagged, r.checked.days) &&
        metric(r.checked.walking, Number.MAX_SAFE_INTEGER))) &&
    metric(r.days, Number.MAX_SAFE_INTEGER) &&
    r.days > 0 &&
    metric(r.stops, 10000) &&
    metric(r.travel, 100000) &&
    metric(r.buffer, 120) &&
    paces.includes(r.pace) &&
    Array.isArray(r.flags) &&
    r.flags.length > 0 &&
    new Set(r.flags).size === r.flags.length &&
    r.flags.every((k) => flags.includes(k))
  )
}
export function reviewAdvice(value: unknown, source: ReviewRequest): value is ReviewAdvice {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 2) return false
  const { focus, advice } = value as ReviewAdvice
  return (
    source.flags.includes(focus) &&
    typeof advice === 'string' &&
    (advice === '' || advice.trim().length >= 8) &&
    !(
      focus === 'overrun' && /(?:add|increas|extend|more|extra).*?(?:buffer|break|padding)/i.test(advice)
    ) &&
    !(
      source.days === 1 && /(?:another|different|next|later|other|following) day|tomorrow/i.test(advice)
    ) &&
    advice.length <= 260 &&
    !sensitive(advice) &&
    !/[<>\d$#@{}]|www\.|:\/\//i.test(advice) &&
    !Array.from(advice).some((c) => c.charCodeAt(0) < 32)
  )
}
export const reviewPrompt =
  'When checked is present, the traveler has checked the scheduled days using mapped legs. checked.flagged counts days with issues and checked.walking totals known walking minutes across those days. Tailor suggestions to that evidence and the selected pace. Preserve locked visits. Missing connections are unknown, not zero travel. ' +
  'You are a practical Chicago trip editor. Review the supplied anonymous itinerary summary. stops, travel minutes and buffer minutes refer to the current day. Flags may concern any day. Pick the highest priority flag from the supplied list and give one concrete suggestion and a brief reason in one or two short sentences, up to 200 characters. Overrun means the day already finishes late. Recommend shortening a flexible stop, never increasing breaks. For one-day trips, do not propose moving visits to other days. Avoid numeric suggestions. Prioritize closed venues, booking conflicts and late returns before convenience. Respect pace. closed means time outside listed hours, hours means unknown hours, reorder means a better sequence is available, flexible means dates unset, budget means entered costs exceed budget, forecast means allowances may take the trip over budget, break means long stretch without a meal. Suggest only. Never claim an edit occurred or assert new facts. No specific places, names, dates, numbers, prices, hours, links or formatting.'
export const reviewSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['focus', 'advice'],
  properties: { focus: { type: 'string', enum: flags }, advice: { type: 'string' } },
}
