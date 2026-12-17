import { useMemo, useRef, useState } from 'react'
import { BedDouble, FlaskConical, MapPin } from 'lucide-react'
import {
  after,
  chicagoDate,
  initialStay,
  stayValid,
  ratesPath,
  sandboxOrigin,
  type Stay,
  type Quote,
} from '../shared/stay.ts'
import { distance, hotels, walkItems, type Item } from './discovery.ts'
import { matchQuotes } from './match.ts'
import './stays.css'
import { centers, areaNames } from '../shared/areas.ts'
import type { Point } from './geo.ts'
import { summary } from './guide.ts'

const localOnly = import.meta.env.MODE === 'sandbox' && location.origin === sandboxOrigin
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const failure: Record<string, string> = {
  missing: 'No LiteAPI sandbox key configured in worker/.env. You can still choose a map listing.',
  key: 'LiteAPI sandbox key invalid or rejected. Check worker/.env. You can still choose a map listing.',
  limited: 'Nuitée paused searches. Wait a minute before trying again.',
  wait: 'Please wait a few seconds between searches.',
  budget: 'Local test limit reached. Map listings are still available.',
  stay: 'Choose a valid stay of 1–28 nights.',
  provider: 'Sandbox rates could not be loaded. Map listings are still available.',
}
const dateLabel = (s: string) =>
  new Date(s + 'T12:00Z').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
const guests = (n: number) => (n === 1 ? '1 adult' : n + ' adults')
function label(q: Quote) {
  return [q.rating && 'Guest rating ' + q.rating, q.stars && q.stars + ' stars']
    .filter(Boolean)
    .join(' · ')
}
export function useStays(onArea: (point: Point) => void) {
  const [anchor, setAnchor] = useState(1)
  const [stay, setStay] = useState(() => initialStay())
  const [pending, setPending] = useState(false)
  const [quotes, setQuotes] = useState(() => new Map<string, Quote>())
  const [note, setNote] = useState('')
  const [priceFirst, setPriceFirst] = useState(false)
  const request = useRef<AbortController | null>(null)
  const today = chicagoDate()
  const origin = stay.area ? { point: centers[stay.area] } : walkItems[anchor]
  const meters = (i: Item) => distance(i.point, origin.point)
  const listings = useMemo(
    () =>
      [...hotels].sort((a, b) => {
        if (priceFirst) {
          const delta = (quotes.get(a.id)?.usd ?? Infinity) - (quotes.get(b.id)?.usd ?? Infinity)
          if (delta) return delta
        }
        return meters(a) - meters(b)
      }),
    [origin.point, priceFirst, quotes],
  )
  function change(next: Stay) {
    request.current?.abort()
    request.current = null
    setPending(false)
    setNote('')
    setQuotes(new Map())
    setPriceFirst(false)
    setStay(next)
  }
  async function load() {
    if (!localOnly || pending || !stayValid(stay)) return
    change(stay)
    const ctrl = new AbortController()
    request.current = ctrl
    setPending(true)
    try {
      const result = await fetch(ratesPath, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(stay),
        cache: 'no-store',
        redirect: 'error',
        credentials: 'omit',
        signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(16000)]),
      })
      const data = await result.json()
      if (ctrl.signal.aborted) return
      if (!result.ok || data.sandbox !== true || !Array.isArray(data.quotes)) {
        setNote(failure[data.error] || failure.provider)
        return
      }
      const matched = matchQuotes(data.quotes)
      setQuotes(matched)
      setPriceFirst(matched.size > 0)
      setNote(
        matched.size
          ? matched.size +
              (matched.size === 1 ? ' hotel matched.' : ' hotels matched.') +
              ' Test totals in USD for the stay. Additional fees may apply.'
          : 'No test rates matched these map listings. Try other dates.',
      )
    } catch {
      if (!ctrl.signal.aborted) setNote(failure.provider)
    } finally {
      if (!ctrl.signal.aborted) {
        setPending(false)
        request.current = null
      }
    }
  }
  const controls = (
    <div className="stays">
      <label className="near">
        <MapPin size={16} />
        Near
        <select
          aria-label="Distance from"
          value={stay.area ?? anchor}
          onChange={(e) => {
            const value = e.target.value
            if (Object.hasOwn(centers, value)) {
              change({ ...stay, area: value })
              onArea(centers[value])
            } else {
              if (stay.area)
                change({ checkin: stay.checkin, checkout: stay.checkout, adults: stay.adults })
              setAnchor(Number(value))
              setPriceFirst(false)
              onArea(walkItems[Number(value)].point)
            }
          }}
        >
          <optgroup label="Chicago areas">
            {areaNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </optgroup>
          <optgroup label="Landmarks">
            {walkItems.map((i, n) => (
              <option key={i.id} value={n}>
                {i.name}
              </option>
            ))}
          </optgroup>
        </select>
      </label>
      {localOnly && (
        <form
          className="stay-form"
          onSubmit={(e) => {
            e.preventDefault()
            void load()
          }}
        >
          <div className="sandbox-title">
            <FlaskConical size={15} /> LiteAPI sandbox
          </div>
          <p>
            Test prices only · 1 room · US guests · Within 1 km of{' '}
            {stay.area ? stay.area + ' center' : 'downtown'}
          </p>
          <div className="dates">
            <label>
              Check-in
              <input
                required
                type="date"
                value={stay.checkin}
                min={today}
                max={after(today, 365)}
                onChange={(e) => {
                  const checkin = e.target.value
                  const next = { ...stay, checkin }
                  change(
                    checkin && !stayValid(next)
                      ? { ...stay, checkin, checkout: after(checkin, 2) }
                      : next,
                  )
                }}
              />
            </label>
            <label>
              Check-out
              <input
                required
                type="date"
                value={stay.checkout}
                min={after(stay.checkin, 1)}
                max={after(stay.checkin, 28)}
                onChange={(e) => change({ ...stay, checkout: e.target.value })}
              />
            </label>
          </div>
          <div className="stay-actions">
            <select
              aria-label="Adults"
              value={stay.adults}
              onChange={(e) => change({ ...stay, adults: Number(e.target.value) })}
            >
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {guests(n)}
                </option>
              ))}
            </select>
            <button type="submit" disabled={pending || !stayValid(stay)}>
              <BedDouble size={16} />
              {pending ? 'Checking…' : 'Check test rates'}
            </button>
          </div>
          <div role="status" className="stay-note">
            {note}
          </div>
          {quotes.size > 0 && (
            <div className="sort-stays" role="group" aria-label="Order hotels">
              <button type="button" aria-pressed={priceFirst} onClick={() => setPriceFirst(true)}>
                Lowest total
              </button>
              <button type="button" aria-pressed={!priceFirst} onClick={() => setPriceFirst(false)}>
                Nearest first
              </button>
            </div>
          )}
        </form>
      )}
    </div>
  )
  function subtitle(item: Item) {
    const quote = quotes.get(item.id)
    const d = Math.round(meters(item) / 10) * 10
    return (
      <>
        {d > 1000 ? (d / 1000).toFixed(1) + ' km away' : d ? d + ' m away' : 'Less than 10 m away'} ·{' '}
        {summary(item)}
        {quote && <strong className="price">{usd.format(quote.usd)} · test total</strong>}
      </>
    )
  }
  function details(item: Item) {
    const quote = quotes.get(item.id)
    return quote ? (
      <div className="quote">
        <div className="sandbox-title">
          <FlaskConical size={15} /> LiteAPI sandbox
        </div>
        <b>{usd.format(quote.usd)} test total</b>
        <p>
          {dateLabel(stay.checkin)} – {dateLabel(stay.checkout)} · 1 room · {guests(stay.adults)}
        </p>
        {label(quote) && <p>{label(quote)}</p>}
        <p>
          Simulated stay in USD. Additional fees may apply. Check directly with the hotel for actual
          rates and availability.
        </p>
      </div>
    ) : (
      <p>Map listing only. Check directly with the hotel for rates and availability.</p>
    )
  }
  return { listings, controls, subtitle, details, anchor, quotes, priceFirst }
}
