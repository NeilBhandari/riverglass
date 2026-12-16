import { distance, hotels, type Item } from './discovery.ts'
import type { Quote } from '../shared/stay.ts'

function normalized(name: string) {
  return name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/^the\s+/, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]/g, '')
}
// A rate is useful only if the name and location agree, with one match in each direction.
export function matchQuotes(rows: Quote[], listings: Item[] = hotels) {
  const matches = new Map<string, Quote>()
  const skipped = new Set<string>()
  const ids = new Set<string>()
  const duplicate = new Set<string>()
  for (const hit of rows) {
    if (ids.has(hit.id)) duplicate.add(hit.id)
    ids.add(hit.id)
  }
  for (const hit of rows) {
    if (duplicate.has(hit.id) || !hit.id || !Number.isFinite(hit.usd) || hit.usd <= 0 || !hit.name) continue
    const candidates = listings.filter(
      (item) =>
        normalized(item.name) === normalized(hit.name) &&
        distance(item.point, [hit.longitude, hit.latitude]) <= 90,
    )
    if (candidates.length !== 1) continue
    const id = candidates[0].id
    if (matches.has(id)) skipped.add(id)
    matches.set(id, hit)
  }
  for (const id of skipped) matches.delete(id)
  return matches
}
