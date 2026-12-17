import { useState, useLayoutEffect, useRef } from 'react'
import { ArrowUpRight, BookOpen } from 'lucide-react'
import type { Item } from './discovery.ts'
import type { Plan } from './itinerary.ts'
import { street, summary } from './guide.ts'
import { fact, suitableAge } from './theme.ts'
import { checked } from './visitor.ts'
import { weeklyLabel, hoursLabel, weekday, hoursSource } from './hours.ts'
import { VenueNotes } from './VenueNotes.tsx'
import { venueInfo } from './venueInfo.ts'
import { interestsFor } from './suggestions.ts'

export function VisitCard({
  item,
  plan,
  day,
  edit,
}: {
  item: Item
  plan: Plan
  day: number
  edit?: () => void
}) {
  const [show, setShow] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (show) body.current?.scrollIntoView({ block: 'nearest' })
  }, [show])
  const info = fact(item)
  const site = info?.site || item.place?.site
  const url = site && /^https:\/\//i.test(site) ? site : undefined
  const date = weekday(plan.profile.start, day)
  const reasons = edit && show ? interestsFor(plan, day)(item) : []
  const access = !suitableAge(item, plan.profile)
    ? 'This visit conflicts with the group’s age details.'
    : undefined
  return (
    <div ref={body} className="visitor">
      <button type="button" className="visit-toggle" onClick={() => setShow(!show)} aria-expanded={show}>
        <BookOpen size={15} />
        {show ? 'Hide visitor details' : 'Visitor details'}
        {info?.entry && <span>{info.entry}</span>}
      </button>
      {show && (
        <div className="visitor-body">
          <strong>{info?.label ?? item.name}</strong>
          <div>
            {summary(item)}
            {street(item) && ' · ' + street(item)}
          </div>
          {reasons.length > 0 && <div>Matches {reasons.join(' · ')}</div>}
          <VenueNotes item={item} />
          {access && <div className="trip-warn">{access}</div>}
          {info ? (
            <div>
              {info.detail}
              {info.admissionUSD &&
                (date !== undefined && date === info.freeWeekday
                  ? ' · Free entry on your day'
                  : ' · $' + info.admissionUSD + ' USD general adult admission')}
              {info.booking && ' · ' + info.booking}
            </div>
          ) : (
            <div>Admission and age rules need confirmation.</div>
          )}
          <div>
            <b>{hoursSource(item.id, plan.profile.start, day)}</b> ·{' '}
            {date === undefined
              ? weeklyLabel(item.id)
              : hoursLabel(item.id, date, plan.profile.start, day)}
          </div>
          <div className="source-note">
            {info ? 'Venue notes checked ' + checked + '. ' : ''}
            {info?.hours
              ? 'Regular venue hours. '
              : venueInfo(item.id)?.source === 'Chicago Public Library'
                ? 'Usual branch hours. '
                : 'Map hours where available. '}
            Check your date before visiting.
          </div>
          <div className="visitor-actions">
            {url && (
              <a href={url} target="_blank" rel="noopener noreferrer">
                {info ? 'Venue source' : 'Listed website'}
                <ArrowUpRight size={14} />
              </a>
            )}
            {info?.menu && (
              <a href={info.menu} target="_blank" rel="noopener noreferrer">
                {info.dinner && info.kitchen ? 'Dinner menu' : 'Restaurant menu'}
                <ArrowUpRight size={14} />
              </a>
            )}
            {info?.notice && (
              <a href={info.notice} target="_blank" rel="noopener noreferrer">
                Closure notice <ArrowUpRight size={14} />
              </a>
            )}
            {edit && (
              <button type="button" onClick={edit}>
                Edit visit
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
