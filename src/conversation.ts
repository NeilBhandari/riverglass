import { readTravel } from './travel.ts'
import { periods, validSearch, type Period, type Trip, type Wish } from '../shared/profile.ts'
import { digit } from './editLanguage.ts'
import { after } from '../shared/stay.ts'

export function fitsDay(p: Trip, n: number, when?: Period) {
  const days = p.days!
  if (!when) return true
  if (typeof when === 'number') return n === when
  if (when === 'last') return n === days
  if (when === 'early') return n <= Math.ceil(days / 3)
  if (when === 'middle') return n >= Math.ceil(days / 3) && n <= Math.ceil((days * 2) / 3)
  if (when === 'late') return n > Math.max(1, Math.floor(days * 0.6))
  return (
    !!p.start &&
    p.start !== 'Flexible' &&
    new Date(after(p.start, n - 1) + 'T12:00Z').getUTCDay() === periods.indexOf(when) - 4
  )
}
export function windowLabel(when?: Period) {
  if (typeof when === 'number') return 'day ' + when
  if (when === 'last') return 'the last day'
  if (when === 'early') return 'early in the trip'
  if (when === 'middle') return 'mid-trip'
  if (when === 'late') return 'later in the trip'
  return when ?? ''
}

export function timingPhrase(value: string): Period | undefined {
  const s = value.toLowerCase()
  const day = s.match(
    /\bday\s*#?\s*(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b|\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\d+(?:st|nd|rd|th)) day\b/,
  )
  if (day) return digit(day[1] ?? day[2]) || undefined
  if (/\b(last|final) (?:day|morning|afternoon|evening)\b/.test(s)) return 'last'
  if (/\blater (?:on|in|during)|\btowards? the end\b|\bnear the end\b/.test(s)) return 'late'
  if (/\bmid[- ]?(?:week|trip)|\bmiddle of\b/.test(s)) return 'middle'
  if (/\bearly (?:on|in|during)|\bat the beginning\b/.test(s)) return 'early'
}
// The cloud assistant classifies free-form requests. These short commands also
// work offline. Unclear requests keep their original text for a scope choice.
export type Scope = 'new' | 'brief'
export type Proposal = { scope: Scope; change: Trip; provider: string }
export function localScope(input: string): Scope | undefined {
  const s = input
    .trim()
    .toLowerCase()
    .replace(/\b([a-z]+)[ -]day\b/g, (word, n) =>
      Number.isSafeInteger(digit(n)) ? digit(n) + ' day' : word,
    )
    .replace(/^(?:please |can you |could you )+/, '')
  if (
    /^(?:(?:make|plan|build|create|start|design|give)(?: me| us)? (?:an? )?(?:(?:new|fresh|different|another|chicago|\d+[- ]day) )*|(?:a )?(?:new|another) )(?:trip|itinerary|vacation|getaway)\b|^start (?:over|fresh|from scratch)\b/.test(
      s,
    )
  )
    return 'new'
  if (
    !/\b(?:stop|day|night) ?#?\d+\b/.test(s) &&
    /^(?:make|change|adjust|set|update|extend) (?:it|this|(?:my |the |our )?(?:budget|trip|itinerary|pace))\b/.test(
      s,
    ) &&
    !/\b(?:minutes?|hours?|am|pm|later|earlier)\b/.test(s)
  )
    return 'brief'
  if (
    /^(?:(?:we|i)(?:'m|'re| are| am)? |our |my )?(?:arrival|departure|check[ -]?in|arriv|leav|depart|land|youngest)/i.test(
      s,
    ) &&
    Object.keys(readTravel(s)).length
  )
    return 'brief'
  if (timingPhrase(s) && /\b(?:want|would like|include|interested in)\b/.test(s)) return 'brief'
}

export function combinePreferences(local: Trip, model: Trip): Trip {
  const merged: Trip = { ...model, ...local }
  const key = (s: string) => s.trim().toLowerCase()
  if (local.wishes || model.wishes) {
    const ideas: Wish[] =
      model.wishes ??
      (model.theme && (!local.wishes || local.wishes.some((w) => key(w.theme) === key(model.theme!)))
        ? [{ theme: model.theme, ...(model.searches ? { searches: model.searches } : {}) }]
        : [])
    const pending = [...(local.wishes ?? [])]
    merged.wishes = ideas.map((idea) => {
      let match = pending.findIndex(
        (w) => key(w.theme) === key(idea.theme) || (w.who && 'who' in idea && w.who === idea.who),
      )
      // A model may shorten a clause to the interest alone and omit its
      // traveler. Recover the local relationship only for an unambiguous quote.
      if (match < 0 && !idea.who) {
        const related = pending.filter((w) =>
          (' ' + key(w.theme) + ' ').includes(' ' + key(idea.theme) + ' '),
        )
        if (related.length === 1) match = pending.indexOf(related[0])
      }
      if (match < 0) return idea
      const localWish = pending.splice(match, 1)[0]
      return {
        ...idea,
        ...(/\bevening\b/i.test(localWish.theme) &&
        !/\bevening\b/i.test(idea.theme) &&
        validSearch('evening ' + idea.theme)
          ? { theme: 'evening ' + idea.theme }
          : {}),
        ...(localWish.who ? { who: localWish.who } : {}),
        ...(localWish.when ? { when: localWish.when } : {}),
      }
    })
    merged.wishes.push(
      ...pending.filter(
        (w) =>
          !ideas.some(
            (idea) => key(w.theme).includes(key(idea.theme)) || key(idea.theme).includes(key(w.theme)),
          ),
      ),
    )
    merged.wishes = merged.wishes.slice(0, 8)
    delete merged.theme
    delete merged.searches
  }
  if (local.interests || model.interests) {
    const tags = new Map<string, string>()
    for (const t of [
      ...(merged.wishes?.map((w) => w.theme) ?? []),
      ...(local.interests ?? []),
      ...(model.interests ?? []),
    ]) {
      if (local.wishes?.some((w) => w.theme === t) && !merged.wishes?.some((w) => w.theme === t))
        continue
      if (local.wishes && t === model.theme && !tags.has(key(t))) continue
      if (!tags.has(key(t))) tags.set(key(t), t)
    }
    merged.interests = [...tags.values()].slice(0, 16)
  }
  return merged
}
