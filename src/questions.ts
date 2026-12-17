import { routingSummary } from './routePreferences.ts'
import { paces, transport, walks, type Trip, type Topic } from '../shared/profile.ts'
import { windowLabel } from './conversation.ts'
import { endDate } from './preferences.ts'
export const nights = (p: Trip) => (p.days ?? 0) > 1
export const lodgingNeeded = (p: Trip) => nights(p) && p.lodging === undefined
export const flightNeeded = (p: Trip) => p.flights === undefined
const length = (n: number) => (n === 1 ? '1 day' : n + ' days')
export const party = (n: number) => (n === 1 ? 'Just me' : n + ' travelers')
function format(d: string) {
  return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}
export function when(p: Trip) {
  const end = endDate(p)
  if (!end || !p.start) return 'Flexible dates'
  return format(p.start) + (p.days === 1 ? '' : ' – ' + format(end))
}
export function money(p: Trip) {
  if (typeof p.budget !== 'number') return 'Flexible'
  return (
    p.budget.toLocaleString('en-US', {
      style: 'currency',
      currency: p.currency ?? 'USD',
      currencyDisplay: 'narrowSymbol',
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }) +
    ' ' +
    (p.currency ?? 'USD')
  )
}
function covers(p: Trip) {
  return [
    p.flights === undefined ? '' : p.flights ? 'Flights included' : 'Flights extra',
    p.lodging === undefined ? '' : p.lodging ? 'Hotel included' : 'Hotel extra',
  ]
    .filter(Boolean)
    .join(' · ')
}
export function question(q: Topic, p: Trip) {
  switch (q) {
    case 'intro':
      return 'What’s your ideal Chicago trip?'
    case 'days':
      return 'How long will you be in Chicago? Choose a suggestion or type any number of days.'
    case 'start':
      return p.days === 1 ? 'Which day are you visiting?' : 'When do you want to arrive?'
    case 'travelers':
      return 'Who’s coming along? Count yourself, too.'
    case 'budget':
      return (
        'How much would you like to spend in total' +
        (p.travelers === 2 ? ' for the two of you' : p.travelers! > 1 ? ' for everyone' : '') +
        '?'
      )
    case 'scope':
      return flightNeeded(p) && lodgingNeeded(p)
        ? 'Should that cover flights and your hotel?'
        : 'Does that include ' + (flightNeeded(p) ? 'flights' : 'your hotel') + '?'
    case 'interests':
      return 'What would you love to do here? Pick a few or tell me in your own words.'
    case 'pace':
      return p.days === 1 ? 'How full should your day be?' : 'What pace feels right for your days here?'
    case 'travel':
      return p.walking
        ? 'How would you like to get around?'
        : p.transport
          ? 'How much walking feels comfortable?'
          : 'How do you like to get around, and how much walking feels good?'
    case 'hotel':
      return 'Where would you like to stay? You can choose a hotel for each part of your trip.'
    case 'notes':
      return 'Any must-dos, things to avoid, food preferences or access needs? This answer stays on your device.'
    case 'review':
      return 'Here’s your Chicago trip brief. Tap a detail to change it, or tell me what to adjust.'
  }
}
export type Option = [label: string, change: Trip]
export function choices(q: Topic, p: Trip): Option[] {
  switch (q) {
    case 'intro':
      return [
        ['Weekend for two', { days: 2, travelers: 2 }],
        ['Solo day trip', { days: 1, travelers: 1 }],
        ['Guide me', {}],
      ]
    case 'days':
      return [1, 2, 3, 4, 5].map((days) => [length(days), { days }])
    case 'start':
      return [['Dates are flexible', { start: 'Flexible' }]]
    case 'travelers':
      return [1, 2, 3, 4].map((travelers) => [party(travelers), { travelers }])
    case 'budget':
      return [
        ...(p.days === 1 ? [100, 200, 400] : [500, 1000, 1500]).map((budget): Option => [
          '$' + budget.toLocaleString('en-US'),
          { budget, currency: 'USD' },
        ]),
        ['Flexible', { budget: 'Flexible' }],
      ]
    case 'scope':
      if (flightNeeded(p) && lodgingNeeded(p))
        return [
          ['Hotel only', { lodging: true, flights: false }],
          ['Flights only', { flights: true, lodging: false }],
          ['Both', { flights: true, lodging: true }],
          ['Neither', { flights: false, lodging: false }],
        ]
      return [true, false].map((yes) => [
        (yes ? 'Include ' : 'Exclude ') + (flightNeeded(p) ? 'flights' : 'hotel'),
        flightNeeded(p) ? { flights: yes } : { lodging: yes },
      ])
    case 'pace':
      return paces.map((pace) => [pace, { pace }])
    case 'travel':
      if (p.transport) return walks.map((walking) => [walking, { walking }])
      if (p.walking) return transport.map((transport) => [transport, { transport }])
      return [
        ['Transit + some walking', { transport: 'Public transit', walking: 'Moderate walks' }],
        ['Rides + short walks', { transport: 'Taxi or rideshare', walking: 'Short walks' }],
        ['Long walks', { transport: 'Walk', walking: 'Long walks' }],
        ['Flexible', { transport: 'Flexible', walking: 'Flexible' }],
      ]
    case 'hotel':
      return [
        'Downtown',
        'Boutique',
        'Budget-friendly',
        ...(p.days! > 2 ? ['Split my stay'] : []),
        'Flexible',
        'Already arranged',
      ].map((hotel) => [hotel, { hotel }])
    case 'notes':
      return [['That’s everything', { notes: 'None' }]]
    default:
      return []
  }
}
export function recap(p: Trip, change: Trip) {
  if (change.days && change.travelers) {
    const trip =
      length(change.days) + (change.travelers === 1 ? ' on your own' : ' for ' + change.travelers)
    const funds =
      change.budget && change.budget !== 'Flexible'
        ? ', with ' +
          money(p) +
          ' to spend' +
          (p.flights === false ? ' before flights' : p.flights ? ' including flights' : '')
        : ''
    const cruise = p.interests?.includes('River cruises') && p.interests.includes('Architecture')
    const wish = cruise
      ? 'an architecture cruise'
      : p.interests?.includes('Live music')
        ? 'live music'
        : p.interests?.includes('Food')
          ? 'good food'
          : p.interests?.includes('Art & museums')
            ? 'art and museums'
            : undefined
    return (
      trip +
      funds +
      '.' +
      (wish
        ? ' I’ll keep ' +
          wish +
          (p.hotel && p.hotel.endsWith('hotel') ? ' and a ' + p.hotel : '') +
          ' in mind.'
        : '')
    )
  }
  const bits = [
    change.days && length(change.days),
    change.start && when(p),
    change.travelers && (change.travelers === 1 ? 'solo' : 'for ' + change.travelers),
    change.budget && (change.budget === 'Flexible' ? 'flexible budget' : money(p) + ' total'),
    covers({
      flights: change.flights !== undefined ? p.flights : undefined,
      lodging: change.lodging !== undefined ? p.lodging : undefined,
    }),
    change.interests?.join(', '),
    change.pace,
    change.transport,
    change.walking,
    routingSummary(change),
    change.hotel && p.hotel,
    change.must && 'must do ' + change.must,
    change.avoid && 'avoid ' + change.avoid,
    change.diet,
    change.access,
  ].filter(Boolean)
  if (bits.length === 1 && change.interests?.length)
    return 'I’ll plan around ' + change.interests.join(' · ') + '.'
  if (bits.length <= 1) return ''
  return 'Got it. ' + bits.join(' · ') + '.'
}
export type Row = [topic: Topic, label: string, description: string]
export function rows(p: Trip) {
  const out: Row[] = []
  if (p.days) out.push(['days', 'Length', length(p.days)])
  if (p.start) out.push(['start', 'Dates', when(p)])
  if (p.travelers) out.push(['travelers', 'Group', party(p.travelers)])
  if (p.budget) out.push(['budget', 'Total', money(p)])
  if (p.budget !== 'Flexible' && covers(p)) out.push(['scope', 'Includes', covers(p)])
  if (p.interests)
    out.push([
      'interests',
      'Interests',
      p.interests
        .map((x) => {
          const when = p.wishes?.find((w) => w.theme === x)?.when
          return x + (when ? ' (' + windowLabel(when) + ')' : '')
        })
        .join(' · '),
    ])
  if (p.pace) out.push(['pace', 'Pace', p.pace])
  if (p.transport || p.walking)
    out.push([
      'travel',
      'Getting around',
      [p.transport, p.walking, routingSummary(p)].filter(Boolean).join(' · '),
    ])
  if (p.hotel) out.push(['hotel', 'Stay', p.hotel])
  const notes = [
    p.must && 'Must do — ' + p.must,
    p.avoid && 'Avoid — ' + p.avoid,
    p.diet,
    p.access,
    p.notes !== 'None' && p.notes,
  ].filter(Boolean)
  if (notes.length || p.notes) out.push(['notes', 'Notes', notes.join(' · ') || 'None'])
  return out
}
