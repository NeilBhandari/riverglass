import { storyRequest } from '../shared/story.ts'
import { reviewRequest } from '../shared/review.ts'
import { validEditRequest } from '../shared/edits.ts'
import { askPath, validRequest, sensitive } from '../shared/profile.ts'
import { webOrigin, siteOrigin, siteEndpoint } from '../shared/origin.ts'
import { makeAI, type AIEnv } from './ai.ts'
import { readJson, reply } from './http.ts'
import { makeAlerts } from './alerts.ts'
import { wantsAlerts } from '../shared/alerts.ts'
const alerts = makeAlerts((url, options) => fetch(url, options))

// This deployment has no file server, hotel handler or arbitrary proxy.
// A single named Durable Object protects the upstream budget across regions.
type HostedEnv = AIEnv & {
  SITE_ORIGIN?: string
  PLANNER_RATE: { limit(input: { key: string }): Promise<{ success: boolean }> }
  TRIP_BUDGET: {
    idFromName(name: string): unknown
    get(id: unknown): { fetch(request: Request): Promise<Response> }
  }
}
type Usage = { day: string; attempts: number; paused: string[] }
type State = {
  storage: {
    get(key: string): Promise<Usage | undefined>
    put(key: string, value: Usage): Promise<void>
  }
}
const dailyAttempts = 20
const day = () => new Date().toISOString().slice(0, 10)
const limited = () => reply(429, { error: 'limit' })

export class TripBudget {
  private state: State
  private env: AIEnv
  private epoch = ''
  private handle?: ReturnType<typeof makeAI>
  constructor(state: State, env: AIEnv) {
    this.state = state
    this.env = env
  }
  private async send(input: RequestInfo | URL, options?: RequestInit) {
    const store = this.state.storage
    const current = day()
    const previous = await store.get('usage')
    const usage: Usage = previous?.day === current ? previous : { day: current, attempts: 0, paused: [] }
    const service = new URL(input instanceof Request ? input.url : String(input)).hostname
    if (usage.attempts >= dailyAttempts || usage.paused.includes(service)) return limited()
    usage.attempts++
    // Commit before sending. Fail closed if storage is unavailable. No chat or IP is stored here.
    await store.put('usage', usage)
    const response = await fetch(input, options)
    if ([401, 402, 403, 429].includes(response.status)) {
      const latest = await store.get('usage')
      if (latest?.day === current)
        await store.put('usage', { ...latest, paused: [...latest.paused, service] })
    }
    return response
  }
  async fetch(request: Request) {
    const current = day()
    if (!this.handle || this.epoch !== current) {
      this.epoch = current
      this.handle = makeAI(this.send.bind(this), Date.now, readJson, reply)
    }
    return this.handle(await readJson(request, 4096).catch(() => null), this.env)
  }
}

const cors = (res: Response, origin: string) => {
  const headers = new Headers(res.headers)
  headers.set('Access-Control-Allow-Origin', origin)
  headers.set('Vary', 'Origin')
  headers.set('Cache-Control', 'private, no-store')
  headers.set('Access-Control-Allow-Methods', 'POST')
  headers.set('Access-Control-Allow-Headers', 'Content-Type')
  headers.set('Access-Control-Max-Age', '600')
  return new Response(res.body, { status: res.status, headers })
}

export default {
  async fetch(request: Request, env: HostedEnv) {
    const url = new URL(request.url)
    const origin = webOrigin(env.SITE_ORIGIN)
    const domainEndpoint =
      url.origin === siteOrigin && origin === siteOrigin && url.pathname === siteEndpoint
    if ((!domainEndpoint && url.pathname !== askPath) || url.search)
      return reply(404, { error: 'route' })
    if (!origin || request.headers.get('Origin') !== origin) return reply(403, { error: 'origin' })
    if (request.method === 'OPTIONS' && request.headers.get('Access-Control-Request-Method') === 'POST')
      return cors(new Response(null, { status: 204 }), origin)
    const fail = (status: number, error: string) => cors(reply(status, { error }), origin)
    if (request.method !== 'POST') return fail(405, 'method')
    if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
      return fail(415, 'json')
    if (env.AI_FREE_ONLY !== 'true') return fail(503, 'offline')
    try {
      const client = request.headers.get('CF-Connecting-IP')
      if (!client) return fail(403, 'client')
      if (!(await env.PLANNER_RATE.limit({ key: client })).success) return fail(429, 'wait')
      const data = await readJson(request, 4096).catch(() => null)
      if (wantsAlerts(data)) return cors(await alerts(), origin)
      if (
        data &&
        typeof data === 'object' &&
        Object.keys(data).length === 1 &&
        'status' in data &&
        data.status === true
      ) {
        const status = makeAI(fetch, Date.now, readJson, reply)
        return cors(await status(data, env), origin)
      }
      if (
        !storyRequest(data) &&
        !reviewRequest(data) &&
        !validEditRequest(data) &&
        (!validRequest(data) || sensitive(data.text))
      )
        return fail(400, 'input')
      const budget = env.TRIP_BUDGET.get(env.TRIP_BUDGET.idFromName('chicago-planner'))
      const response = await budget.fetch(
        new Request('https://planner.internal/preferences', {
          method: 'POST',
          body: JSON.stringify(data),
        }),
      )
      return cors(response, origin)
    } catch {
      return fail(503, 'unavailable')
    }
  },
}
