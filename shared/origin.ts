// The personal site's static page and the single optional inference route.
export const siteOrigin = 'https://neilbhandari.net'
export const sitePath = '/riverglass'
export const siteEndpoint = sitePath + '/api/preferences'

// Only a public web origin belongs in the site build. Reject credentials,
// fragments, paths, wildcards and query strings before bundling anything.
export function webOrigin(value: unknown): string {
  if (typeof value !== 'string' || !value) return ''
  try {
    const url = new URL(value)
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash ||
      !url.hostname.includes('.') ||
      url.hostname.endsWith('.')
    )
      return ''
    return value === url.origin || value === url.origin + '/' ? url.origin : ''
  } catch {
    return ''
  }
}
