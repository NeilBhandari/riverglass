import { sensitive, validSearch, type Trip } from '../shared/profile.ts'
import { storyRequest, type StoryRequest, type StoryStop } from '../shared/story.ts'
import { type Plan, wishMatchers, category } from './itinerary.ts'
import { coreIds } from './pedestrian.ts'
import { getItem } from './discovery.ts'
import { fitsDay, windowLabel } from './conversation.ts'
import { note, summary } from './guide.ts'
import { themeMatcher } from './theme.ts'

const clean = (s: string) => !sensitive(s) && !/[<>\p{Cc}]/u.test(s)
const publicLabel = (s: string, n: number) => (clean(s) ? s.slice(0, n) : '')
export function storyParts(plan: Plan) {
  const p: Trip = plan.profile
  const interests = wishMatchers(p)
  const single = themeMatcher(p)
  const left = new Set(p.wishes?.map((_, i) => i))
  const rows: { stop: StoryStop; id: string; index: number; minutes: number }[] = []
  let privateStops = 0
  for (const [key, d] of Object.entries(plan.days)) {
    const day = Number(key)
    d.stops.forEach(({ id, duration }, index) => {
      // Never send user-entered titles, notes, custom locations, lodging,
      // building addresses, budgets, saved messages or precise dates.
      const item = id ? getItem(id) : undefined
      if (
        !item ||
        !id ||
        (!item.place && !(coreIds.has(id) && item.building?.name && item.name === item.building.name)) ||
        (id.startsWith('poi/') && !note(item)) ||
        item.kind === 'hotel' ||
        !clean(item.name)
      ) {
        privateStops++
        return
      }
      const matches: string[] = []
      p.wishes?.forEach((w, i) => {
        if (fitsDay(p, day, w.when) && interests[i](item)) {
          left.delete(i)
          matches.push(
            (w.who ? w.who + ' · ' : '') + w.theme + (w.when ? ' · ' + windowLabel(w.when) : ''),
          )
        }
      })
      if (p.theme && single(item)) matches.push(p.theme)
      const label = category(item)
      if (p.interests?.includes(label)) matches.push(label)
      const stop = {
        day,
        place: item.name.slice(0, 96),
        kind: publicLabel(item.place ? summary(item) : label, 72) || 'Visit',
        interests: [...new Set(matches.filter(clean))].slice(0, 4).map((s) => s.slice(0, 90)),
      }
      rows.push({ stop, id, index, minutes: duration })
    })
  }
  const pages: { body: StoryRequest; rows: typeof rows }[] = []
  for (const row of rows) {
    let page = pages.at(-1)
    if (
      !page ||
      page.rows.length >= 12 ||
      (page.body.stops[0] && row.stop.day - page.body.stops[0].day >= 3) ||
      new TextEncoder().encode(JSON.stringify({ ...page.body, stops: [...page.body.stops, row.stop] }))
        .length > 3890
    ) {
      page = { body: { explain: true, days: p.days!, pace: p.pace!, stops: [] }, rows: [] }
      pages.push(page)
    }
    page.body.stops.push(row.stop)
    page.rows.push(row)
  }
  const missing = [...left].map((i) => {
    const w = p.wishes![i]
    return w.theme + (w.when ? ' (' + windowLabel(w.when) + ')' : '')
  })
  if (p.theme && !rows.some((r) => r.stop.interests.includes(p.theme!))) missing.push(p.theme)
  // Missing public interests may inform the existing first explanation.
  // Never transmit group requirements, age limits, or reasons for exclusion.
  const unmet = [...left].map((i) => p.wishes![i].theme)
  if (p.theme && missing.includes(p.theme)) unmet.push(p.theme)
  const first = pages[0]?.body
  if (first)
    for (const label of unmet.filter(validSearch).slice(0, 8)) {
      const unplaced = [...(first.unplaced ?? []), label]
      if (new TextEncoder().encode(JSON.stringify({ ...first, unplaced })).length <= 3890)
        first.unplaced = unplaced
    }
  return { pages: pages.filter((page) => storyRequest(page.body)), missing, privateStops }
}
