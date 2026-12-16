import { useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  BedDouble,
  Check,
  ChevronLeft,
  MapPin,
  Plus,
  Search,
  Trash2,
} from 'lucide-react'
import { after } from '../shared/stay.ts'
import { getItem, hotels, readSaved, results, type Item } from './discovery.ts'
import {
  category,
  labelOf,
  moveStop,
  nameOf,
  putStay,
  setDay,
  timeFor,
  createPlan,
  type Plan,
  type Activity,
  type StayBlock,
  type PlaceRef,
} from './itinerary.ts'
import { routedIds } from './pedestrian.ts'

export function calendar(p: Plan, n: number) {
  const start = p.profile.start
  if (!start || start === 'Flexible') return ''
  return new Date(after(start, n - 1) + 'T12:00Z').toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
}
export function clock(n: number) {
  const h = Math.floor(n / 60) % 24
  return (
    (h % 12 || 12) +
    ':' +
    String(n % 60).padStart(2, '0') +
    (h >= 12 ? ' PM' : ' AM') +
    (n >= 1440 ? ' +' + Math.floor(n / 1440) + 'd' : '')
  )
}
export function cash(n: number, p: Plan) {
  return n.toLocaleString('en-US', {
    style: 'currency',
    currency: p.profile.currency ?? 'USD',
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  })
}
export const amount = (s: string) => (s.trim() === '' ? undefined : Number(s))
export function PriceInput({
  value,
  set,
  label,
}: {
  value: string
  set: (s: string) => void
  label: string
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        inputMode="decimal"
        min={0}
        max={1e9}
        step="0.01"
        placeholder="Unknown"
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  )
}
export function DayInput({
  p,
  n,
  set,
  label,
  min = 1,
  max = p.profile.days!,
}: {
  p: Plan
  n: string
  set: (s: string) => void
  label: string
  min?: number
  max?: number
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        required
        value={n}
        onChange={(e) => set(e.target.value)}
      />
      {Number.isInteger(+n) && +n >= min && +n <= max && calendar(p, +n) && (
        <span>{calendar(p, +n)}</span>
      )}
    </label>
  )
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
const suggestions = routedIds.map(getItem).filter((x) => x.kind !== 'hotel')
const filters = ['Sights', 'Food', 'Saved']
export function Finder({
  hotel,
  query = '',
  choose,
  active,
}: {
  hotel?: boolean
  query?: string
  choose: (r: PlaceRef) => void
  active?: Item
}) {
  const [search, setSearch] = useState(query)
  const [tab, setTab] = useState('Sights')
  const q = norm(search)
  const saved = readSaved()
  const food = (x: Item) => ['restaurant', 'cafe'].includes(x.kind)
  const matches = (x: Item) =>
    norm([x.name, x.kind, x.building?.address, category(x)].join(' ')).includes(q)
  const list = hotel
    ? hotels.filter(matches)
    : q
      ? results('')
          .filter((x) => x.kind !== 'hotel' && matches(x))
          .sort((a, b) => Number(norm(b.name).startsWith(q)) - Number(norm(a.name).startsWith(q)))
      : tab === 'Saved'
        ? saved.map(getItem).filter((x) => x.kind !== 'hotel')
        : suggestions.filter((x) => (tab === 'Food' ? food(x) : !food(x)))
  const typed = search.trim()
  const selected =
    active && (hotel ? active.kind === 'hotel' : active.kind !== 'hotel') ? active : undefined
  return (
    <div className="finder">
      <label className="find-control">
        <Search size={17} />
        <input
          type="search"
          maxLength={120}
          aria-label={hotel ? 'Find hotel' : 'Find activity'}
          placeholder={hotel ? 'Hotel name or area' : 'Search the map or type your own'}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault()
          }}
        />
      </label>
      {selected && (
        <button type="button" className="pick-line emphasis" onClick={() => choose({ id: selected.id })}>
          <MapPin size={15} />
          Use {selected.name}
        </button>
      )}
      {!q && !hotel && (
        <div className="options">
          {filters.map((t) => (
            <button type="button" key={t} aria-pressed={t === tab} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </div>
      )}
      {typed && !/[<>]/.test(typed) && (
        <button type="button" className="pick-line emphasis" onClick={() => choose({ custom: typed })}>
          <Plus size={16} />
          Use “{typed}” without a map pin
        </button>
      )}
      {!list.length && (
        <p>
          {tab === 'Saved' && !q
            ? 'Save a place in the guide to find it here.'
            : 'I couldn’t find a map match. You can enter your own name.'}
        </p>
      )}
      {list.map((x) => (
        <button type="button" key={x.id} className="pick-line" onClick={() => choose({ id: x.id })}>
          {hotel ? <BedDouble size={16} /> : <MapPin size={16} />}
          <span>
            <strong>{x.name}</strong>
            <small>{x.building?.address || category(x)}</small>
          </span>
          <Plus size={16} />
        </button>
      ))}
    </div>
  )
}

export type EditView =
  | { kind: 'activity'; index?: number; seed?: PlaceRef; query?: string }
  | { kind: 'stay'; original?: StayBlock; from: number; until: number; seed?: PlaceRef; query?: string }
type FormProps = {
  plan: Plan
  day: number
  view: EditView
  back: () => void
  target?: Item
  commit: (p: Plan, message: string, n?: number) => void
  focus: (x?: Item) => void
}

export function EditPlace({ plan, day, view, back, target, commit, focus }: FormProps) {
  const stops = plan.days[day]?.stops ?? []
  const count = plan.profile.days!
  const hotel = view.kind === 'stay'
  const at = view.kind === 'activity' ? view.index : undefined
  const activity = at === undefined ? undefined : stops[at]
  const original = hotel ? view.original : undefined
  const existing = activity ?? original
  const [chosen, setChosen] = useState<PlaceRef | undefined>(view.seed ?? existing)
  const [minutes, setMinutes] = useState(
    String(activity?.duration ?? timeFor(chosen?.id ? getItem(chosen.id) : undefined)),
  )
  const [start, setStart] = useState(
    activity?.time === undefined
      ? ''
      : String(Math.floor(activity.time / 60)).padStart(2, '0') +
          ':' +
          String(activity.time % 60).padStart(2, '0'),
  )
  const [date, setDate] = useState(String(hotel ? view.from : day))
  const [until, setUntil] = useState(String(hotel ? view.until : day))
  const [price, setPrice] = useState(String(original?.rate ?? activity?.price ?? ''))
  const [each, setEach] = useState(!!activity?.perPerson)
  const [finding, setFinding] = useState(!chosen)
  const currency = plan.profile.currency ?? 'USD'
  const overlaps =
    hotel && plan.stays.filter((s) => s !== original && s.from < +until && s.until > +date)
  function pick(ref: PlaceRef) {
    setChosen(ref)
    setFinding(false)
    setPrice('')
    if (!hotel) setMinutes(String(timeFor(ref.id ? getItem(ref.id) : undefined)))
    focus(ref.id ? getItem(ref.id) : undefined)
  }
  function submit() {
    if (!chosen || finding) return
    const place = chosen.id ? { id: chosen.id } : { custom: chosen.custom }
    if (hotel) {
      const stays = putStay(
        plan.stays,
        { ...place, from: +date, until: +until, rate: amount(price) },
        count,
        original,
      )
      commit(createPlan(plan.profile, plan, stays), 'Stays updated. I kept your edited days.', +date)
      return
    }
    const [hours, mins] = start.split(':').map(Number)
    const stop: Activity = {
      ...place,
      duration: +minutes,
      time: start ? hours * 60 + mins : undefined,
      price: amount(price),
      perPerson: each,
    }
    const updated = [...stops]
    if (at !== undefined) updated.splice(at, 1)
    if (+date === day) {
      updated.splice(at ?? updated.length, 0, stop)
      commit(setDay(plan, day, updated), activity ? 'Stop updated.' : 'Added to day ' + day + '.')
    } else {
      const other = plan.days[+date]?.stops ?? []
      commit(
        setDay(setDay(plan, day, updated), +date, [...other, stop]),
        'Added to day ' + date + '.',
        +date,
      )
    }
  }
  const prompt = hotel
    ? 'Where will you stay?'
    : activity
      ? 'What would you change?'
      : 'Where should we go?'
  return (
    <form
      className="trip-form"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <button
        type="button"
        className="text-action"
        onClick={() => (finding && chosen ? setFinding(false) : back())}
      >
        <ChevronLeft size={16} />
        Back
      </button>
      <h2>{prompt}</h2>
      {finding ? (
        <>
          <p>
            {hotel
              ? 'Pick a downtown hotel, or type another stay anywhere in the city.'
              : 'Choose a place or add a personal activity. You can also tap a building on the map.'}
          </p>
          <Finder hotel={hotel} query={view.query} choose={pick} active={target} />
        </>
      ) : (
        chosen && (
          <>
            <button type="button" className="pick-line selected-place" onClick={() => setFinding(true)}>
              {hotel ? <BedDouble size={17} /> : <MapPin size={17} />}
              <span>
                <strong>{nameOf(chosen)}</strong>
                <small>{chosen.id ? labelOf(chosen) : 'Off map'}</small>
              </span>
              Replace
            </button>
            {target &&
              target.id !== chosen.id &&
              (hotel ? target.kind === 'hotel' : target.kind !== 'hotel') && (
                <button className="text-action" type="button" onClick={() => pick({ id: target.id })}>
                  Use {target.name}
                </button>
              )}
            {hotel ? (
              <>
                <div className="input-grid">
                  <DayInput p={plan} label="Check-in day" n={date} set={setDate} max={count - 1} />
                  <DayInput
                    p={plan}
                    label="Checkout day"
                    min={Math.max(2, +date + 1)}
                    n={until}
                    set={setUntil}
                  />
                </div>
                {+until > +date && +date >= 1 && +until <= count && (
                  <p>
                    {+until - +date} {+until - +date === 1 ? 'night' : 'nights'} ·{' '}
                    {amount(price) === undefined
                      ? 'Enter your group rate if you know it.'
                      : cash((+until - +date) * Number(price), plan) + ' for the group'}
                  </p>
                )}
                <PriceInput
                  value={price}
                  set={setPrice}
                  label={'Per night for everyone · ' + currency}
                />
                {overlaps && overlaps.length > 0 && (
                  <p className="trip-warn">
                    These nights will replace part or all of {overlaps.map(nameOf).join(', ')}. Any other
                    nights stay in place.
                  </p>
                )}
                {original && (+date > original.from || +until < original.until) && (
                  <p className="trip-warn">Nights you trim from this stay will be unassigned.</p>
                )}
                <p>I’ll refresh nearby suggestions on unedited days. No reservation is made.</p>
              </>
            ) : (
              <>
                <div className="input-grid">
                  <DayInput p={plan} label="Day" n={date} set={setDate} />
                  <label>
                    Minutes
                    <input
                      type="number"
                      min="1"
                      max="1440"
                      required
                      value={minutes}
                      onChange={(e) => setMinutes(e.target.value)}
                    />
                  </label>
                  <label>
                    Fixed start
                    <input
                      type="time"
                      aria-label="Fixed start"
                      value={start}
                      onChange={(e) => setStart(e.target.value)}
                    />
                  </label>
                  <PriceInput value={price} set={setPrice} label={'Cost · ' + currency} />
                </div>
                <div className="choice-line">
                  {start ? (
                    <button type="button" className="text-action" onClick={() => setStart('')}>
                      Use auto time
                    </button>
                  ) : (
                    <span>Auto start</span>
                  )}
                  <label>
                    <input type="checkbox" checked={each} onChange={(e) => setEach(e.target.checked)} />
                    Per person
                  </label>
                </div>
                {at !== undefined && (
                  <div className="options">
                    {[-1, 1].map((delta) => (
                      <button
                        type="button"
                        key={delta}
                        disabled={at + delta < 0 || at + delta >= stops.length}
                        onClick={() =>
                          commit(moveStop(plan, day, at, day, at + delta), 'Order updated.')
                        }
                      >
                        {delta === -1 ? (
                          <>
                            <ArrowUp size={15} />
                            Earlier
                          </>
                        ) : (
                          <>
                            <ArrowDown size={15} />
                            Later
                          </>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
            <button className="primary" type="submit">
              <Check size={16} />
              {hotel ? 'Save stay' : activity ? 'Save changes' : 'Add to day ' + date}
            </button>
            {existing && (
              <button
                type="button"
                className="text-action remove"
                onClick={() => {
                  if (hotel)
                    commit(
                      createPlan(
                        plan.profile,
                        plan,
                        plan.stays.filter((s) => s !== original),
                      ),
                      'Stay removed.',
                    )
                  else
                    commit(
                      setDay(
                        plan,
                        day,
                        stops.filter((_, i) => i !== at),
                      ),
                      'Stop removed.',
                    )
                }}
              >
                <Trash2 size={15} />
                {hotel ? 'Remove stay' : 'Remove stop'}
              </button>
            )}
          </>
        )
      )}
    </form>
  )
}
