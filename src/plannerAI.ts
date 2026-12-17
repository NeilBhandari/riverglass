import { validStory, type Story, type StoryRequest } from '../shared/story.ts'
import type { Proposal } from './conversation.ts'
import { reviewAdvice, type ReviewRequest, type ReviewAdvice } from '../shared/review.ts'
import {
  validEditRequest,
  validFragments,
  type Fragment,
  validIntent,
  type Intent,
} from '../shared/edits.ts'
import { askPath, sensitive, validTrip, validSearch, type Trip, type Topic } from '../shared/profile.ts'
import { siteOrigin, sitePath, siteEndpoint } from '../shared/origin.ts'
import { sandboxOrigin } from '../shared/stay.ts'

const hosted = import.meta.env.RIVERGLASS_API_ORIGIN as string | undefined
const endpoint =
  import.meta.env.MODE === 'sandbox' && location.origin === sandboxOrigin
    ? askPath
    : hosted && location.protocol === 'https:'
      ? hosted + askPath
      : import.meta.env.MODE === 'domain' &&
          location.origin === siteOrigin &&
          [sitePath, sitePath + '/'].includes(location.pathname)
        ? siteEndpoint
        : ''
export const hasBackend = !!endpoint
export async function fetchAlerts(signal: AbortSignal) {
  if (!endpoint) throw Error('Offline')
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ctaAlerts: true }),
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    signal,
  })
  if (!response.ok) throw Error('No service information')
  const data = await response.json()
  if (
    typeof data?.asOf !== 'string' ||
    !data.asOf ||
    !Array.isArray(data.notices) ||
    !data.status ||
    typeof data.status !== 'object' ||
    Object.values(data.status).some((s) => typeof s !== 'string') ||
    data.notices.some(
      (n: import('../shared/alerts.ts').Notice) =>
        !n ||
        typeof n.title !== 'string' ||
        (n.text !== undefined && typeof n.text !== 'string') ||
        !Array.isArray(n.lines) ||
        !Array.isArray(n.stations) ||
        ![...n.lines, ...n.stations].every((s) => typeof s === 'string'),
    )
  )
    throw Error('No service information')
  return data as import('../shared/alerts.ts').Bulletin
}
const provider = (s: unknown) => s === 'Groq' || s === 'Cloudflare'
let nextRequest = 0
async function request(body: object, signal: AbortSignal) {
  if (!hasBackend) throw Error('Offline')
  if (!('status' in body)) nextRequest = Date.now() + 6300
  const res = await fetch(endpoint, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (res.status === 429) throw Error('AI paused')
  if (!res.ok) throw Error('Unavailable')
  return res.json()
}
export async function configured() {
  if (!hasBackend) return []
  try {
    const data = await request({ status: true }, AbortSignal.timeout(3000))
    if (Array.isArray(data?.providers)) return data.providers.filter(provider) as string[]
  } catch {
    /* Stay on device if the local Worker is down. */
  }
  return []
}
export function privateReply(text: string, q: Topic) {
  return q === 'notes' || sensitive(text)
}
export async function readWithAI(
  text: string,
  topic: Topic,
  today: string,
  signal: AbortSignal,
): Promise<{ provider: string; change: Trip }> {
  const res = await request(
    { text, topic, today },
    AbortSignal.any([signal, AbortSignal.timeout(32000)]),
  )
  if (
    !provider(res?.provider) ||
    !validTrip(res.change) ||
    (!Object.keys(res.change).length && res.clarify !== true) ||
    (res.change.start && res.change.start !== 'Flexible' && res.change.start < today)
  )
    throw Error('Invalid result')
  return res
}

export async function reviewWithAI(
  body: ReviewRequest,
  signal: AbortSignal,
): Promise<{ provider: string; review: ReviewAdvice }> {
  const res = await request(body, AbortSignal.any([signal, AbortSignal.timeout(32000)]))
  if (!provider(res?.provider) || !reviewAdvice(res.review, body)) throw Error('Invalid review')
  return res
}

export async function explainWithAI(
  body: StoryRequest,
  signal: AbortSignal,
): Promise<{ story: Story; provider: string }> {
  // Wait out the same free-tier cooldown as the request that made the plan.
  while (Date.now() < nextRequest) {
    await new Promise<void>((resolve) =>
      window.setTimeout(resolve, Math.min(6500, nextRequest - Date.now())),
    )
    signal.throwIfAborted()
  }
  const reply = await request(body, AbortSignal.any([signal, AbortSignal.timeout(32000)]))
  if (!provider(reply?.provider) || !validStory(reply.story, body)) throw Error('Invalid explanation')
  return reply
}
export async function readEdit(
  text: string,
  signal: AbortSignal,
): Promise<
  | { intent: Intent; provider: string; searches?: string[] }
  | { changes: Fragment[]; provider: string }
  | Proposal
  | { explain: true; provider: string }
> {
  const body = { edit: true, text }
  if (!validEditRequest(body)) throw Error('Local only')
  const reply = await request(body, AbortSignal.any([signal, AbortSignal.timeout(32000)]))
  if (provider(reply?.provider) && validFragments(reply.changes, text)) return reply
  if (provider(reply?.provider) && reply.explain === true) return reply
  if (
    provider(reply?.provider) &&
    (reply.scope === 'new' || reply.scope === 'brief') &&
    validTrip(reply.change)
  )
    return reply
  if (!provider(reply?.provider) || !validIntent(reply.intent, text)) throw Error('Invalid edit')
  if (
    reply.searches !== undefined &&
    (!Array.isArray(reply.searches) || reply.searches.length > 4 || !reply.searches.every(validSearch))
  )
    throw Error('Invalid searches')
  return reply
}
