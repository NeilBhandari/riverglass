import { reviewAdvice, type ReviewRequest, type ReviewAdvice } from '../shared/review.ts'
import { validEditRequest, validIntent, type Intent } from '../shared/edits.ts'
import { askPath, sensitive, validTrip, type Trip, type Topic } from '../shared/profile.ts'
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
const provider = (s: unknown) => s === 'Groq' || s === 'Cloudflare'
async function request(body: object, signal: AbortSignal) {
  if (!hasBackend) throw Error('Offline')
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
    AbortSignal.any([signal, AbortSignal.timeout(14500)]),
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
  const res = await request(body, AbortSignal.any([signal, AbortSignal.timeout(14500)]))
  if (!provider(res?.provider) || !reviewAdvice(res.review, body)) throw Error('Invalid review')
  return res
}

export async function readEdit(
  text: string,
  signal: AbortSignal,
): Promise<{ intent: Intent; provider: string }> {
  const body = { edit: true, text }
  if (!validEditRequest(body)) throw Error('Local only')
  const reply = await request(body, AbortSignal.any([signal, AbortSignal.timeout(14500)]))
  if (!provider(reply?.provider) || !validIntent(reply.intent, text)) throw Error('Invalid edit')
  return reply
}
