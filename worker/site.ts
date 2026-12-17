import planner from './hosted.ts'
import { siteEndpoint, sitePath } from '../shared/origin.ts'

export { TripBudget } from './hosted.ts'

// Cloudflare serves the HTML and hashed map data before invoking this handler.
// The portfolio link uses a capital R. Keep query parameters on the canonical URL.
export default {
  async fetch(request: Request, env: Parameters<typeof planner.fetch>[1]) {
    const url = new URL(request.url)
    if (url.pathname === siteEndpoint) return planner.fetch(request, env)
    if (
      (request.method === 'GET' || request.method === 'HEAD') &&
      (url.pathname === '/Riverglass' || url.pathname === '/Riverglass/')
    ) {
      url.pathname = sitePath
      return Response.redirect(url.href, 308)
    }
    return new Response('Not found', { status: 404 })
  },
}
