import { chicagoDate } from '../shared/stay.ts'
import type { Trip } from '../shared/profile.ts'
import type { Intent, Verb } from '../shared/edits.ts'

const words = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
]
const ordinals = [
  'zeroth',
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
  'eleventh',
  'twelfth',
]
export const digit = (word: string) => {
  const v = word.toLowerCase()
  return words.includes(v)
    ? words.indexOf(v)
    : ordinals.includes(v)
      ? ordinals.indexOf(v)
      : Number(v.replace(/(st|nd|rd|th)$/, ''))
}
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const number = '(?:\\d+|' + words.join('|') + ')'
const dayPattern =
  '(?:day|night)\\s*#?\\s*' +
  number +
  '|' +
  weekdays.join('|') +
  '|tomorrow|today|the next day|next day|last day|last night|(?:the )?(?:' +
  ordinals.slice(1).join('|') +
  '|\\d+(?:st|nd|rd|th)) (?:day|night)'
const timePattern = 'noon|midnight|\\d{1,2}(?::\\d\\d)?\\s*(?:a\\.?m\\.?|p\\.?m\\.?)|\\d{1,2}:\\d\\d'
export function parseDay(
  s: string,
  trip: Trip,
  current: number,
  today = chicagoDate(),
): number | undefined {
  const raw = s
    .trim()
    .toLowerCase()
    .replace(/^(?:on|to|from|for)\s+/, '')
    .replace(/^the /, '')
  const start = trip.start === 'Flexible' ? undefined : trip.start
  if (!raw || raw === 'this day' || raw === 'current day') return current
  if (raw === 'last day') return trip.days!
  if (raw === 'last night') return trip.days! - 1
  const numbered = raw.match(/^(\w+) (?:day|night)$/)
  if (numbered && Number.isSafeInteger(digit(numbered[1]))) return digit(numbered[1])
  if (raw === 'next day') return current + 1
  if (raw === 'today' || raw === 'tomorrow') {
    const base = start ? 1 + Math.round((Date.parse(today) - Date.parse(start)) / 86400000) : current
    return base + Number(raw === 'tomorrow')
  }
  const weekday = weekdays.indexOf(raw)
  if (weekday >= 0) {
    if (!start) return
    const n = 1 + ((7 + weekday - new Date(start + 'T12:00Z').getUTCDay()) % 7)
    if (n + 7 <= trip.days!) return
    return n
  }
  const n = digit(raw.replace(/^(?:days?|nights?)\s*#?\s*/, ''))
  if (Number.isSafeInteger(n)) return n
}
export function parseTime(raw: string) {
  const value = raw
    .toLowerCase()
    .replace(/[.\s]/g, '')
    .replace(/^(?:at|to)/, '')
  if (value === 'noon') return 720
  if (value === 'midnight') return 0
  const m = value.match(/^(\d{1,2})(?::([0-5]\d))?([ap]m)?$/)
  if (!m || (!m[2] && !m[3])) return
  const h = Number(m[1])
  if (m[3] ? h < 1 || h > 12 : h > 23) return
  return (m[3] ? (h % 12) + (m[3] === 'pm' ? 12 : 0) : h) * 60 + Number(m[2] ?? 0)
}
export function parseDuration(s: string) {
  const m = s
    .toLowerCase()
    .trim()
    .match(/^(\d+(?:\.\d+)?|[a-z]+)\s*(hours?|hrs?|h|minutes?|mins?|m)$/)
  if (!m) return
  const n = digit(m[1]) * (m[2].startsWith('h') ? 60 : 1)
  if (Number.isInteger(n) && n > 0 && n <= 1440) return n
}
export function offsetMinutes(raw: string) {
  const v = raw
    .trim()
    .toLowerCase()
    .replace(/^(?:back|later|earlier)\s+(?:by\s+)?|(?:\s+)(?:later|earlier)$/g, '')
    .replace(/^an? /, '1 ')
    .replace(/^half an hour$/, '30 minutes')
  if (v === raw.trim().toLowerCase()) return
  const amount = parseDuration(v)
  if (amount) return /\bearlier\b/i.test(raw) ? -amount : amount
}
export function stopNumber(s: string, count: number) {
  const str = s
    .toLowerCase()
    .trim()
    .replace(/^(?:the|my|our)\s+/, '')
  if (/^(?:last|final)(?: (?:stop|activity|place))?$/.test(str)) return count
  const m = str.match(
    /^(?:(?:stop|activity|place)\s*(?:number\s*)?#?\s*|#)(\w+)$|^(\w+)(?:\s+(?:stop|activity|place))?$/,
  )
  if (m) {
    const n = digit(m[1] ?? m[2])
    if (Number.isInteger(n)) return n
  }
}

export const multipleEdits = (s: string) =>
  /\b(?:and|then|also)\s+(?:please\s+)?(?:add|remove|drop|move|change|replace|swap|switch|set|schedule|make|cut|delete|skip|transfer|reschedule|push)\b/i.test(
    s,
  )
export const priceRequest = (s: string) =>
  /\b(?:cheap(?:er|est)?|less expensive|lower.cost|affordable|budget.friendl\w*|better price|save money|under [£€$]?\d+)/i.test(
    s,
  )

// Deliberately narrow on-device grammar. Nothing here can mutate the plan.
export function localIntent(text: string): Intent | undefined {
  let s = text
    .trim()
    .replace(/[.!?]+$/, '')
    .replace(
      /^(?:(?:could|can|would) (?:you|we) |please |let.s |actually[, ]+|instead[, ]+|then |also )+/i,
      '',
    )
    .replace(/,?\s+please$/i, '')
    .replace(/\s+instead$/i, '')
    .replace(/^swap out\s+/i, 'replace ')
  const intent = (action: Verb, parts: Partial<Intent> = {}): Intent => ({
    action,
    day: '',
    target: '',
    value: '',
    time: '',
    to: '',
    ...parts,
  })
  if (!s || multipleEdits(s) || /\b(?:don't|do not|except|without changing)\b/i.test(s)) return
  if (/^(?:at |to )?(?:\d{1,2}(?::\d\d)?\s*[ap]m|\d{1,2}:\d\d|noon)$/i.test(s))
    s = 'move it to ' + s.replace(/^(?:at|to) /i, '')
  const range = s.match(/\bnights?\s*(\d+)(?:\s*(?:to|through|–|-|and)\s*(\d+))?\b/i)
  if (range && /\b(?:stay|hotel|sleep|switch|book|lodging)\b/i.test(s)) {
    const value = s
      .replace(range[0], '')
      .replace(
        /^\s*(?:change|switch|move|replace|set|use|put me|put us|book)?\s*(?:(?:my|our|the)\s+)?(?:hotel|lodging|stay|sleep)?\s*/i,
        '',
      )
      .replace(/^(?:(?:for|to|at|in|on|with)\s+)+/i, '')
      .replace(/\s+(?:for|on|from|to)\s*$/i, '')
      .trim()
    if (value) return intent('stay', { day: range[1], to: range[2] ?? '', value })
    return
  }
  const days = [...s.matchAll(new RegExp('\\b(' + dayPattern + ')\\b', 'ig'))]
  let day = days[0]?.[0] ?? '',
    to = ''
  if (days.length > 2) return
  if (days.length === 2) {
    if (!/\b(?:to|onto|until|for)\s*$/i.test(s.slice(0, days[1].index))) return
    to = days[1][0]
  } else if (
    day &&
    /\b(?:move|transfer|shift|reschedule|push)\b/i.test(s) &&
    /\b(?:to|onto|until|for)\s*$/i.test(s.slice(0, days[0].index))
  ) {
    to = day
    day = ''
  }
  s = s
    .replace(
      new RegExp('\\b(?:(?:on|from|to|onto|until|for)\\s+)?(?:' + dayPattern + ')\\b[,\\s]*', 'gi'),
      ' ',
    )
    .trim()
  const hold = s.match(/^(lock|keep|pin|unlock|unpin)\s+(.+?)(?:\s+(?:in place|as is|fixed|locked))?$/i)
  if (hold) return intent(/^un/i.test(hold[1]) ? 'unlock' : 'lock', { day, target: hold[2].trim() })
  if (
    (day &&
      /\b(?:relax|relaxed|relaxing|less busy|less packed|lighter|slow(?:er)?|easier|more free time)\b/i.test(
        s,
      )) ||
    /^(?:make (?:it|this day) )?(?:less busy|more relaxed|lighter|easier|slow down)$/i.test(s)
  )
    return intent('relax', { day })
  if (
    /\b(?:less walking|walk less|reduce (?:the |my |our )?walking|shorter walk|optimi[sz]e (?:the |my |our )?(?:route|walk)|cut down on walking)\b/i.test(
      s,
    )
  )
    return intent('shorten_walk', { day })
  const relative = s.match(
    /^(?:move|shift|push|start|make|reschedule)\s+(.+?)\s+((?:back\s+(?:by\s+)?.+)|(?:(?:\d+(?:\.\d+)?|[a-z]+)\s*(?:minutes?|mins?|hours?|hrs?|h|m)|half an hour)\s+(?:later|earlier))$/i,
  )
  if (relative && offsetMinutes(relative[2]) !== undefined)
    return intent('move', { day, to, target: relative[1], time: relative[2] })
  const timeMatch = s.match(new RegExp('\\b(?:to|at|until|for|around)\\s+(' + timePattern + ')$', 'i'))
  const time = timeMatch?.[1] ?? ''
  if (timeMatch) s = s.slice(0, timeMatch.index).trim()
  const parts = { day, time, to }
  let m = s.match(/^(?:replace|swap|switch|change)\s+(.+?)\s+(?:with|for|to|instead of)\s+(.+)$/i)
  if (m && /^(?:(?:the|my|our) )?(?:hotel|stay|lodging)$/i.test(m[1].trim()))
    return intent('stay', { day, to, value: m[2] })
  if (m && !parseDuration(m[2]) && !/[$£€¥₹]/.test(m[2]))
    return intent(/^swap/i.test(s) && stopNumber(m[2], 1) !== undefined ? 'swap' : 'replace', {
      ...parts,
      target: m[1],
      value: m[2],
    })
  m = s.match(/^(?:swap|switch)\s+(?:stops?\s+)?(.+?)\s+and\s+(.+)$/i)
  if (m) return intent('swap', { ...parts, target: m[1], value: m[2] })
  m = s.match(/^(?:remove|skip|drop|cut|delete|take out|cancel)\s+(.+)$/i)
  if (m) return intent('remove', { ...parts, target: m[1] })
  m = s.match(
    /^(?:make|set|change|spend|allow|give)\s+(.+?)\s+(?:to |for |last |take )?(\w+(?:\.\d+)?\s*(?:minutes?|mins?|hours?|hrs?|h|m))$/i,
  )
  if (m) return intent('duration', { ...parts, target: m[1], value: m[2] })
  m = s.match(
    /^(?:set|make|change|price)\s+(?:the cost of |the price of )?(.+?)\s+(?:cost |to |at )?([$£€¥₹]?\d+(?:\.\d{1,2})?(?:\s+(?:each|per person|total|for everyone))?)$/i,
  )
  if (m && /[$£€¥₹]|\bcost\b|\bprice\b/.test(s))
    return intent('price', { ...parts, target: m[1], value: m[2] })
  m = s.match(/^(?:add|include|schedule|fit in|visit|find me|find us|find)\s+(.+)$/i)
  if (m) return intent('add', { ...parts, value: m[1] })
  m = s.match(/^(?:move|push|reschedule|set|change|start|shift|transfer|put)\s+(.+)$/i)
  if (m && (time || to)) return intent('move', { ...parts, target: m[1] })
}
