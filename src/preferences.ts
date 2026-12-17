import { readRouting } from './routePreferences.ts'
import { readTravel } from './travel.ts'
import { parse } from 'chrono-node/en'
import { chicagoDate, after } from '../shared/stay.ts'
import { validSearch, sensitive, validTrip, type Trip, type Topic } from '../shared/profile.ts'
import { preferences, display } from './guide.ts'
import { timingPhrase } from './conversation.ts'
import { classify } from './interests.ts'

const numbers = [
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
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
  'twenty',
]
const numWords = new RegExp('\\b(' + numbers.join('|') + ')\\b', 'gi')
const flex =
  /^(?:skip|flexible|not sure|unsure|open|whatever|any|no preference|no limit|i don.t know|no idea|surprise me)\b/i
const separated = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1
const clean = (s: string) => s.trim().replace(/[.!?]+$/, '')
export function nextTopic(p: Trip): Topic {
  if (!p.days) return 'days'
  if (!p.start) return 'start'
  if (!p.travelers) return 'travelers'
  if (!p.budget) return 'budget'
  if (p.budget !== 'Flexible' && (p.flights === undefined || (p.lodging === undefined && p.days > 1)))
    return 'scope'
  if (!p.interests?.length) return 'interests'
  if (!p.pace) return 'pace'
  if (!p.transport || !p.walking) return 'travel'
  if (p.days > 1 && !p.hotel) return 'hotel'
  if (!p.notes) return 'notes'
  return 'review'
}
export function mergeTrip(p: Trip, change: Trip, replaceInterests = false): Trip {
  const out = { ...p, ...change }
  if (change.transport === 'Drive' && !change.noDrive) delete out.noDrive
  if (out.noDrive && out.transport === 'Drive') out.transport = 'Public transit'
  if (change.interests && !replaceInterests)
    out.interests = [
      ...new Set([...(p.interests ?? []).filter((x) => x !== 'Open to ideas'), ...change.interests]),
    ].slice(0, 16)
  if (p.wishes) {
    const kept = p.wishes.filter(
      (w) =>
        (!replaceInterests || out.interests?.includes(w.theme)) &&
        !change.wishes?.some((x) => x.who === w.who && x.theme === w.theme),
    )
    const wishes = [...(change.wishes ?? []), ...kept].slice(0, 8)
    if (wishes.length) out.wishes = wishes
    else delete out.wishes
  }
  if (change.theme && !change.searches && p.theme !== change.theme) delete out.searches
  if (
    replaceInterests &&
    change.interests &&
    !change.theme &&
    !change.interests.includes(p.theme ?? '')
  ) {
    delete out.theme
    delete out.searches
  }
  if (out.budget === 'Flexible') {
    delete out.flights
    delete out.lodging
    delete out.currency
  }
  if (out.days === 1) {
    delete out.lodging
    delete out.hotel
  }
  if (out.hotel === 'Already arranged' && out.budget !== 'Flexible') out.lodging = false
  if (out.budget && out.budget !== 'Flexible') out.currency ??= 'USD'
  return out
}
export type Reading = { change: Trip; warning?: string }
export function interpret(input: string, q: Topic, prior: Trip = {}, today = chicagoDate()): Reading {
  const text = clean(input).replace(/\s+/g, ' ')
  const s = text
    .toLowerCase()
    .replace(
      /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[- ](one|two|three|four|five|six|seven|eight|nine)\b)?\b/g,
      (_, tens, units) =>
        String(
          20 +
            10 *
              ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'].indexOf(
                tens,
              ) +
            (units ? numbers.indexOf(units) : 0),
        ),
    )
    .replace(numWords, (w) => String(numbers.indexOf(w)))
    .replace(/(\d)[–-](day|night|week|person)/g, '$1 $2')
  const p: Trip = {}
  const unsure = flex.test(text)
  const plain = /^\d+$/.test(s) ? Number(s) : undefined
  const warn = (warning: string) => ({ change: {}, warning })
  if (/(?:gsk_|[a-z0-9_-]{36,}|\bapi[ _-]?key\b)/i.test(text))
    return warn('Please leave keys and private account information out of your trip details.')
  if (!text || text.length > 600) return warn('Could you keep that to 600 characters or less?')
  if (q === 'notes')
    return {
      change: {
        notes: /^(?:no|none|nothing|nope|skip|no thanks|nothing else)$/i.test(text) ? 'None' : text,
      },
    }
  if (
    /\b(?:plan|trip|travel|visit) (?:to |for |in )?(?:paris|london|new york|boston|miami|tokyo|las vegas)\b/.test(
      s,
    )
  )
    return warn('I can plan for Chicago right now. Would a Chicago trip work?')
  if (/(?:^|\s)(?:-\d+|\d*\.\d+)\s*(?:days?|nights?|weeks?)\b/.test(s))
    return warn('How many whole days will you be here?')
  const duration = s.match(/\b(\d+)\s*(days?|nights?|weeks?)\b/)
  if (duration && !s.slice(0, duration.index).endsWith('in '))
    p.days =
      Number(duration[1]) * (duration[2].startsWith('week') ? 7 : 1) +
      Number(duration[2].startsWith('night'))
  else if (/\b(day trip|just today|a day|one day|day only)\b/.test(s)) p.days = 1
  else if (/\blong weekend\b/.test(s)) p.days = 3
  else if (/\bweekend\b/.test(s)) p.days = 2
  else if (/\b(a|1) week\b/.test(s)) p.days = 7
  else if (q === 'days' && plain !== undefined) p.days = plain
  if (q === 'hotel' && prior.days) delete p.days
  const travelers = s.match(
    /\b(?:party of|group of|there are|we(?:'re| are)|for|us)\s+(\d+)\b(?![/-]\d|\s*(?:days?|nights?|weeks?|dollars?|usd|hours?|am|pm)\b)/,
  )
  const count = s.match(/\b(\d+)\s*(?:people|travelers?|travellers?|persons?|of us|guests?|adults?)\b/)
  const kids = s.match(/\b(\d+)\s*(?:kids?|children|child)\b/)
  if (count) p.travelers = Number(count[1]) + (count[0].includes('adult') ? Number(kids?.[1] ?? 0) : 0)
  else if (travelers) p.travelers = Number(travelers[1])
  else if (/\b(solo|alone|just me|myself|on my own)\b/.test(s)) p.travelers = 1
  else if (
    /\b(couple|both of us|my (?:wife|partner|husband|girlfriend|boyfriend) and (?:i|me)|me and my (?:wife|partner|husband|girlfriend|boyfriend))\b/.test(
      s,
    )
  )
    p.travelers = 2
  else if (q === 'travelers' && plain !== undefined) p.travelers = plain
  if (
    (p.days !== undefined && (!Number.isSafeInteger(p.days) || p.days < 1)) ||
    (p.travelers !== undefined && (p.travelers > 30 || p.travelers < 1))
  )
    return warn('Please use a positive whole number of days and 1–30 travelers.')

  if (
    (q === 'start' && unsure) ||
    /flexible dates|dates (?:are )?flexible|no set dates|dates? (?:are )?open/.test(s)
  )
    p.start = 'Flexible'
  else if (
    !plain &&
    /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\d[-/]\d|\b(?:today|tomorrow|(?:this|next) weekend|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i.test(
      text,
    )
  ) {
    // A relative duration ("four days") is not the arrival date.
    const dates = text.replace(
      /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+)[ -]+(?:days?|nights?|weeks?)\b(?!\s+(?:from|after|before))/gi,
      (m, at) => (/\bin\s+$/i.test(text.slice(0, at)) ? m : ' '),
    )
    const date = parse(dates.replace(/\bthrough\b/gi, 'to'), new Date(today + 'T12:00:00'), {
      forwardDate: true,
    }).find(
      (t) =>
        (t.start.isCertain('day') || t.start.isCertain('weekday')) &&
        !/^\d+ (days?|nights?)$/i.test(t.text),
    )
    if (date) {
      const iso = (v: typeof date.start) =>
        [v.get('year'), v.get('month'), v.get('day')].map((x) => String(x).padStart(2, '0')).join('-')
      p.start = iso(date.start)
      if (p.start < today) return warn('That date is in the past. When would you like to arrive?')
      if (date.end) {
        const days = separated(p.start, iso(date.end))
        if (days < 1) return warn('Choose an end date on or after your arrival.')
        if (p.days && p.days !== days && duration)
          return warn('The dates and trip length don’t match. Which dates should I use?')
        p.days = days
      }
    }
  }
  const money = s.replace(/(\d),(?=\d{3}\b)/g, '$1')
  const price =
    money.match(
      /(?:[$€£₹¥]|\b(?:usd|eur|gbp|cad|aud|inr|jpy|mxn)\s*|\bbudget(?: of| is| around)?\s+)(\d+(?:\.\d+)?)(k\b)?/,
    ) ??
    money.match(
      /\b(\d+(?:\.\d+)?)(k\b)?\s*(?:dollars?|usd|eur|gbp|cad|aud|inr|jpy|mxn|bucks|budget)\b/,
    ) ??
    (q === 'budget'
      ? money.match(/^(?:about |under |around )?(\d+(?:\.\d+)?)(k\b)?(?: total| for .*| per .*| each)?$/)
      : null)
  if (price) {
    let total = Number(price[1]) * (price[2] ? 1000 : 1)
    if (/per (person|traveler)|\beach\b/.test(s)) {
      const people = p.travelers ?? prior.travelers
      if (!people) return warn('What’s the total budget for your whole group?')
      total *= people
    }
    if (/per (day|night)|a night|daily budget/.test(s))
      return warn('Could you give me one total for the whole trip instead of a daily rate?')
    if (total <= 0 || total > 1000000)
      return warn('Give me a positive trip total up to 1,000,000, or choose a flexible budget.')
    p.budget = Math.round(total * 100) / 100
    p.currency = (
      /€/.test(text)
        ? 'EUR'
        : /£/.test(text)
          ? 'GBP'
          : /₹/.test(text)
            ? 'INR'
            : /¥/.test(text)
              ? 'JPY'
              : (s.match(/\b(usd|eur|gbp|cad|aud|inr|jpy|mxn)\b/)?.[1].toUpperCase() ??
                prior.currency ??
                'USD')
    ) as Trip['currency']
  } else if ((q === 'budget' && unsure) || /flexible budget|no (?:set )?budget/.test(s))
    p.budget = 'Flexible'
  const scope = s
    .replace(/\b(?:but|however|and (?=(?:exclud|includ|without|no\b)))\b/g, ',')
    .replace(/\s+(?=(?:excluding|including|without|not including)\b)/g, ',')
    .split(/[,.;]/)
  for (const part of scope) {
    if (
      q !== 'scope' &&
      !/includ|exclud|without|plus|no flights|covered|separat|not counting/.test(part)
    )
      continue
    const exclude = /exclud|without|not includ|not counting|separat|covered|\bno\b/.test(part)
    if (/flights?|airfare/.test(part)) p.flights = !exclude
    if (/hotel|stay|lodging|accommodation/.test(part)) p.lodging = !exclude
  }
  if (q === 'scope') {
    if (/^(both|everything|all in)/.test(s)) {
      p.lodging = true
      p.flights = true
    }
    if (/^(neither|activities only)/.test(s)) {
      p.lodging = false
      p.flights = false
    }
    if (/only/.test(s)) {
      if (p.lodging) p.flights = false
      else if (p.flights) p.lodging = false
    }
    if (/^(yes|no)$/.test(s)) {
      if (prior.flights !== undefined) p.lodging = s === 'yes'
      else if (prior.lodging !== undefined || prior.days === 1) p.flights = s === 'yes'
    }
  }
  if (/\b(relax\w*|laid.back|slow|easy|leisurely|chill|unhurried|gentle)\b/.test(s)) p.pace = 'Relaxed'
  else if (/\b(pack\w*|busy|fast|intense|full days?|action.packed)\b/.test(s)) p.pace = 'Packed'
  else if (/\b(balance\w*|steady|moderate pace|in between)\b/.test(s)) p.pace = 'Balanced'
  if (q === 'pace' && unsure) p.pace = 'Balanced'
  if (
    /short walks?|little walking|limited walking|avoid walking|minimal walking|not much walking|can.t walk far/.test(
      s,
    )
  )
    p.walking = 'Short walks'
  else if (/long walks?|lots of walking|walk a lot|love walking/.test(s)) p.walking = 'Long walks'
  else if (/moderate walk|some walking/.test(s)) p.walking = 'Moderate walks'
  if (/\b(transit|bus|train|subway|cta|metro|public transport)\b/.test(s)) p.transport = 'Public transit'
  else if (/\b(taxi|uber|lyft|rideshare)\b/.test(s)) p.transport = 'Taxi or rideshare'
  else if (/\b(car|drive|driving)\b/.test(s)) p.transport = 'Drive'
  else if (/\b(bike|bike share|biking|cycle)\b/.test(s)) p.transport = 'Bike'
  else if (
    /\b(on foot|walk everywhere|walking only|mostly walk|walk)\b/.test(s) &&
    p.walking !== 'Short walks'
  )
    p.transport = 'Walk'
  const routing = readRouting(s)
  Object.assign(p, routing)
  if (routing.routeBy || routing.maxWalk || routing.noDrive || routing.access)
    p.transport = 'Public transit'
  if (q === 'travel' && unsure) {
    if (!prior.transport) p.transport = 'Flexible'
    if (!prior.walking) p.walking = 'Flexible'
  }
  if (/already (?:booked|have a hotel|arranged)|no hotel|staying with/.test(s))
    p.hotel = 'Already arranged'
  else if (
    /\b(?:downtown|luxury|boutique|budget|quiet|affordable|central|riverfront|cheap|upscale)(?: [a-z]+)? (?:hotel|accommodation|room)\b/i.test(
      text,
    )
  )
    p.hotel = text.match(
      /\b(?:downtown|luxury|boutique|budget|quiet|affordable|central|riverfront|cheap|upscale)(?: [a-z]+)? (?:hotel|accommodation|room)\b/i,
    )![0]
  const avoiding = text.match(/\b(?:avoid|skip|stay away from|no|don't want|not into)\s+([^,.;!?]+)/i)
  if (
    avoiding &&
    !/flight|hotel|budget|preference|dates|driv(?:e|ing)|^cars?\b|^more than \d+ min/.test(
      avoiding[1].toLowerCase(),
    )
  )
    p.avoid = avoiding[1]
  if (/touristy|tourist traps/.test(s) && /avoid|not|aren.t|less|skip/.test(s)) p.avoid = 'Tourist traps'
  const must = text.match(/\b(?:must(?: see| do| include)?|definitely want|can.t miss)\s+([^,.;!?]+)/i)
  if (must) p.must = must[1]
  const diet = text.match(
    /\b(?:vegan|vegetarian|halal|kosher|gluten[ -]?free|lactose[ -]?free|allergic to [^,.;!?]+)\b/gi,
  )
  if (diet) p.diet = [...new Set(diet)].join(', ').slice(0, 120)
  const access = text.match(
    /\b(?:wheelchair(?: access(?:ible)?)?|step.free|accessible routes?|no stairs|limited mobility)\b/i,
  )
  if (access) p.access = access[0]
  const positive = avoiding ? text.replace(avoiding[0], '') : text
  const tags: string[] = classify(positive)
  if (/\b(patio|outdoor (?:seating|dining)|dine outside|al fresco)\b/i.test(positive))
    tags.push('Outdoor seating')
  if (diet && !tags.includes('Food')) tags.push('Food')
  const { area, food, themes } = preferences(positive)
  if (q !== 'hotel') {
    for (const word of [
      area,
      food && display(food),
      ...themes.map((t) => t[0].toUpperCase() + t.slice(1)),
    ])
      if (word && !tags.includes(word) && tags.length < 16) tags.push(word)
  }
  if (p.avoid === 'Tourist traps' && !tags.includes('Local spots')) tags.push('Local spots')
  // Preserve a short theme from the traveler's own words when offline too.
  if ((q === 'intro' || q === 'interests' || q === 'review') && !sensitive(text)) {
    const passion = positive
      .match(/\b(?:fans?|lovers?|enthusiasts?|buffs?) of ([^,.!?]{2,48})/i)?.[1]
      ?.trim()
    const phrase = positive.match(
      /\b(?:for |of |into |about |around |^)([^,.!?]{1,40}?\s+(?:lovers?|enthusiasts?|fans?|buffs?))\b/i,
    )?.[1]
    const topic =
      passion ??
      phrase
        ?.split(/\b(?:for|of|about|around|and)\s+/i)
        .at(-1)
        ?.trim() ??
      positive
        .match(
          /\b(?:love|into|interested in|centered (?:on|around)|themed around|focused on)\s+([^,.!?]{2,45})/i,
        )?.[1]
        ?.trim() ??
      positive
        .match(/\b([\w ]{1,35})[- ]themed\b/i)?.[1]
        ?.replace(/^.*\b(?:a|an|the|want|like) /i, '')
        .trim() ??
      positive.match(/\b(?:cats?|felines?|kitties|kittens?|cat caf[eé]s?)\b/i)?.[0]
    if (
      topic &&
      validSearch(topic) &&
      (!tags.length ||
        passion ||
        phrase ||
        (topic.split(/\s+/).length > 1 && !area && !food && !themes.length) ||
        /\b(?:cats?|felines?|kitties|kittens?)\b/i.test(topic))
    ) {
      p.theme = topic
      if (!tags.some((t) => t.toLowerCase() === topic.toLowerCase())) tags.unshift(topic)
    }
  }
  // Capture parallel statements generically for the offline planner. Keep
  // their timing next to each interest rather than guessing an itinerary.
  if (['intro', 'review', 'interests'].includes(q) && !sensitive(positive)) {
    const segments = positive.split(
      /[.!?;,]|\s+(?:and|while|but)\s+(?=(?:my |our |i |on |later |then |the |day ))/i,
    )
    const wishes: NonNullable<Trip['wishes']> = []
    for (const clause of segments) {
      const when = timingPhrase(clause)
      const match = clause.match(
        /\b(?:(?:my|our)\s+([\p{L}]+)|I|we)\s+(?:really\s+)?(?:loves?|likes?|enjoys?|prefers?|wants?|(?:is|am|are) into)\s+(?:to (?:see|visit|try) )?(.+)/iu,
      )
      if (!match || (!match[1] && !when)) continue
      const theme = match[2]
        .split(
          /\s+(?:on (?:the )?(?:\w+ day|day (?:\d+|one|two|three|four|five|six|seven|eight|nine|ten))|later in |early in |for \d+ days?)\b/i,
        )[0]
        .replace(/\s+(?:on )?(?:the )?(?:last|final) (morning|afternoon|evening)$/i, ' $1')
        .trim()
      if (validSearch(theme) && wishes.length < 8)
        wishes.push({ theme, ...(match[1] ? { who: match[1] } : {}), ...(when ? { when } : {}) })
    }
    if (wishes.length) {
      p.wishes = wishes
      delete p.theme
      tags.unshift(...wishes.map((w) => w.theme))
      const roles = new Set(wishes.map((w) => w.who).filter(Boolean))
      if (/\b(?:children|kids|child|family|daughter|son)\b/i.test(positive)) tags.push('Family fun')
      if (
        !p.travelers &&
        !prior.travelers &&
        roles.size > 1 &&
        /\bmy\b/i.test(positive) &&
        !/\bour\b/i.test(positive)
      )
        p.travelers = roles.size + 1
    }
  }
  const travel = readTravel(s)
  if (Object.keys(travel).length) p.travel = { ...prior.travel, ...travel }
  if (tags.length) p.interests = [...new Set(tags)].slice(0, 16)
  if (
    /\b(?:multiple|different|several|[2-9]) (?:hotels|neighbou?rhoods)|split (?:my |our |the )?stay\b/.test(
      s,
    )
  )
    p.hotel = 'Split my stay'
  const hotelCount = s.match(/\b(\d+) (?:different )?hotels\b/)
  if (hotelCount && +hotelCount[1] > 1) p.hotel = 'Split across ' + hotelCount[1] + ' hotels'
  if (q === 'hotel' && !p.hotel) {
    p.hotel = unsure ? 'Flexible' : text
    if (!prior.interests?.length) delete p.interests
  }
  if (!Object.keys(p).length) {
    if (q === 'interests' && text.length <= 65 && !text.includes('?'))
      p.interests = [unsure ? 'Open to ideas' : text]
  }
  if (!validTrip(p)) return warn('I didn’t quite catch that. Could you try a shorter answer?')
  return { change: p }
}
export const endDate = (p: Trip) =>
  p.start && p.start !== 'Flexible' && p.days ? after(p.start, p.days - 1) : undefined
