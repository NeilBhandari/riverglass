import { after } from '../shared/stay.ts'
import { venueInfo } from './venueInfo.ts'
import { visitor } from './visitor.ts'
import type { Interval } from './hours.ts'

const closed = new Set(
  '2026-12-25 2027-01-01 2027-01-18 2027-02-12 2027-02-15 2027-03-01 2027-03-28 2027-05-31 2027-06-18 2027-06-19 2027-07-04 2027-07-05 2027-09-06 2027-11-25 2027-12-24 2027-12-25 2027-12-31 2028-01-01'.split(
    ' ',
  ),
)
const early = new Set(['2026-12-24', '2026-12-31', '2027-11-24'])
const dates = new Map<string, string>()
export function dateAt(start?: string, n?: number) {
  if (!n || !start || start === 'Flexible') return
  const key = start + '|' + n
  if (!dates.has(key)) {
    if (dates.size >= 64) dates.clear()
    dates.set(key, after(start, n - 1))
  }
  return dates.get(key)
}
// Only override dates with published exceptions. Uncertain reopenings stay
// visible as a warning and never turn into a confirmed date.
export function specialHours(id: string, date: string, usual?: Interval[]): Interval[] | undefined {
  if (venueInfo(id)?.source === 'Chicago Public Library') {
    if (closed.has(date)) return []
    if (early.has(date)) return usual?.filter(([a]) => a < 900).map(([a, b]) => [a, Math.min(b, 900)])
  }
  if (!visitor(id)) return
  if (id === 'node/3575515095' && date >= '2026-12-20' && date <= '2027-01-04') return []
  const md = date.slice(5)
  const thanksgiving = md >= '11-22' && md <= '11-28' && new Date(date + 'T12:00Z').getUTCDay() === 4
  if (id === 'way/210308110') {
    if (thanksgiving || md === '12-25' || md === '01-01') return []
    if (date === '2026-12-24' || date === '2026-12-31') return [[660, 900]]
    if (date === '2026-12-26') return [[660, 960]]
    const when = new Date(date + 'T12:00Z')
    if (when.getUTCDay() === 4 && when.getUTCDate() >= 15 && when.getUTCDate() <= 21)
      return [[780, 1200]]
  }
  if (id === 'way/210259386') {
    if (date === '2026-12-24') return [[600, 840]]
    if (['2026-12-25', '2026-12-31', '2027-01-01'].includes(date)) return []
  }
  if (id === 'node/6423952898') {
    if (thanksgiving || md === '12-25' || md === '01-01') return []
    if (
      md === '12-24' ||
      md === '12-31' ||
      (md >= '11-21' && md <= '11-27' && new Date(date + 'T12:00Z').getUTCDay() === 3)
    )
      return [[600, 900]]
  }
  if (id === 'way/210537354' && (thanksgiving || md === '12-25' || (md >= '01-01' && md <= '01-05')))
    return []
  if (id === 'node/8978674855') {
    if (thanksgiving || md === '12-24') return [[600, 1080]]
    if (md === '12-25') return [[720, 1080]]
    if (md === '12-31') return [[600, 1200]]
    if (md === '01-01') return [[600, 1260]]
  }
  if (
    id === 'relation/15899437' &&
    date.startsWith('2026-') &&
    ['01-01', '03-14', '05-25', '07-04', '09-07', '11-26', '12-25'].includes(md)
  )
    return []
  if (id === 'way/209942973') {
    if (['2026-12-24', '2026-12-25', '2026-12-31', '2027-01-01'].includes(date)) return []
    if (date >= '2026-12-07' && date <= '2026-12-30') {
      const dow = new Date(date + 'T12:00Z').getUTCDay()
      return [[dow === 0 || dow === 6 ? 660 : 600, 1020]]
    }
  }
  if (id === 'node/2979738790' && date >= '2026-12-07' && date <= '2027-01-10') return []
  if (id === 'node/3744841481' && new Date(date + 'T12:00Z').getUTCDay() === 0) return []
}
export function calendarWarning(id: string, date: string) {
  if (id === 'node/2979738790' && date > '2027-01-10' && date <= '2027-01-31')
    return 'Check the reopening date after renovations'
  if (id === 'way/209942973' && date >= '2027-01-06' && date <= '2027-01-09')
    return 'Check the winter closure dates'
}
