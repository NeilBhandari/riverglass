import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import {
  ArrowUp,
  Cloud,
  BedDouble,
  Bookmark,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Play,
  Route,
  GripVertical,
  FolderOpen,
  MapPin,
  Minus,
  Pencil,
  Plus,
  Sparkles,
  Undo2,
  Wallet,
  X,
} from 'lucide-react'
import type { Preview, Reference } from './edits.ts'
import { type Item, getItem } from './discovery.ts'
import {
  colorFor,
  fillOpenDay,
  chooseMode,
  labels,
  costOf,
  gaps,
  stopDetail,
  themeNote,
  moveStop,
  nameOf,
  schedule,
  type Plan,
  type StayBlock,
} from './itinerary.ts'
import {
  calendar,
  cash,
  clock,
  EditPlace,
  type EditView,
  DayInput,
  PriceInput,
  amount,
} from './tripForms.tsx'
import { travelSummary } from './travel.ts'
import { VisitCard } from './VisitCard.tsx'
import { TimeOptions } from './TimeOptions.tsx'
import { Spending, Review } from './TripReview.tsx'
import { TripLeg } from './TripLeg.tsx'
import { DayTools } from './DayTools.tsx'
import { useWalking } from './walkClient.ts'
import { TransitBudget } from './TransitBudget.tsx'
import { citywide } from './cityData.ts'
import { setRouting } from './routePreferences.ts'
import { TripStory } from './TripStory.tsx'
import { SheetGrip } from './SheetGrip.tsx'
import { TravelMode, type Progress } from './TravelMode.tsx'
import { OptimizeTrip, type RequestView } from './OptimizeTrip.tsx'
import { routeAdvice } from './routeAdvice.ts'
import { RoutePlayer } from './RoutePlayer.tsx'
import { routeTrack, type Jump, type Trace } from './routeTrack.ts'
import type { TripLayer } from './dayRoute.ts'
import './itinerary.css'
import type { Proposal } from './conversation.ts'
import { TripAssistant, type EditSession } from './TripAssistant.tsx'
import { wordLimit } from '../shared/profile.ts'

export type MapControls = {
  target?: Item
  trace: Trace
  sync: (layer?: TripLayer) => void
  locate: (item?: Item) => void
  overview: () => void
}
type Props = {
  explain: boolean
  guideReady?: boolean
  providers: string[]
  cloud: boolean
  setCloud: (value: boolean) => void
  planRequest: (text: string, fresh: boolean, proposal?: Proposal) => boolean
  plan: Plan
  open: boolean
  day: number
  changeDay: (day: number) => void
  change: (p: Plan) => void
  notice: string
  saved: boolean
  library: () => void
  error: string
  save: () => void
  brief: () => void
  minimize: () => void
  map: MapControls
}
const tabs = ['Itinerary', 'Stays', 'Budget'] as const
type Tab = (typeof tabs)[number]
function spanText(from: number, until: number) {
  return (
    'Day ' + from + ' → ' + until + ' · ' + (until - from) + (until - from === 1 ? ' night' : ' nights')
  )
}
export function TripEditor({
  guideReady,
  explain,
  providers,
  cloud,
  setCloud,
  planRequest,
  plan,
  day,
  changeDay,
  change,
  open,
  save,
  saved,
  library,
  error,
  notice,
  brief,
  minimize,
  map,
}: Props) {
  const [explaining, setExplaining] = useState(explain)
  const [reviewing, setReviewing] = useState(false)
  const [progress, setProgress] = useState<Progress>()
  const [optimizer, compareTrip] = useState<RequestView>()
  const pendingPreview = useRef<Preview | undefined>(undefined)
  const rememberPreview = useCallback((preview?: Preview) => {
    pendingPreview.current = preview
  }, [])
  const [request, setRequest] = useState<EditSession>()
  const assistant = request?.source === plan && request.day === day ? request : undefined
  const usingCloud = cloud && providers.length > 0
  const input = useRef<HTMLInputElement>(null)
  const [tab, setTab] = useState<Tab>('Itinerary')
  const [form, setForm] = useState<EditView>()
  const [jump, setJump] = useState(false)
  const [jumpTo, setJumpTo] = useState(String(day))
  const [title, setTitle] = useState(plan.title)
  const [message, setMessage] = useState('')
  const [draft, setDraft] = useState('')
  const [undo, setUndo] = useState<{ plan: Plan; day: number }[]>([])
  const [flight, setFlight] = useState(String(plan.flights ?? ''))
  const scroll = useRef<HTMLDivElement>(null)
  const dragging = useRef<number | null>(null)
  const p = plan.profile,
    count = p.days!,
    currency = p.currency ?? 'USD'
  const { target, locate, overview, sync } = map
  useEffect(() => {
    if (!open) setRequest(undefined)
  }, [open])
  const walks = useWalking(
    useCallback(() => schedule(plan, day), [plan, day, guideReady]),
    open && tab === 'Itinerary',
  )
  const today = walks.value
  const [routePreview, mapView] = useState<import('./balance.ts').Proposal['preview']>()
  const mapped = (optimizer && routePreview?.view) || today
  const advice = useMemo(
    () => (explaining && !walks.loading ? routeAdvice(today) : undefined),
    [today, walks.loading, explaining],
  )
  const alternative = advice?.option
  const track = useMemo(() => (walks.loading ? [] : routeTrack(mapped)), [mapped, walks.loading])
  const slots = useMemo(() => new Map(track.map((leg, index) => [leg.slot, index])), [track])
  const [preview, setCursor] = useState<{ track: typeof track; spot: Jump }>()
  const cursor = preview?.track === track ? preview.spot : undefined
  const canFollow = tab === 'Itinerary' && open && !form && !jump && !assistant
  const seek = useCallback(
    (spot: Jump) => {
      setCursor({ track, spot })
      if (scroll.current) scroll.current.scrollTop = 0
    },
    [track],
  )
  function legOptions(slot: number) {
    const index = slots.get(slot)
    const connection = today.connections[slot]
    const leg = slot === today.stops.length ? today.back : today.stops[slot]?.leg
    return (
      <TripLeg
        key={connection?.key ?? slot}
        connection={connection}
        reroute={(request) => startOptimizer({ request: { ...request, slot }, origin: 'On device' })}
        clearDetour={() => {
          if (!connection) return
          const original = plan.days[day]
          const detours = { ...original.detours }
          delete detours[connection.key]
          commit(
            { ...plan, days: { ...plan.days, [day]: { ...original, detours } } },
            'Route restrictions cleared for this leg.',
          )
        }}
        profile={p}
        sections={index === undefined ? undefined : track[index].sections}
        compact={track.length > 1}
        start={(fraction = 0) => {
          if (index !== undefined) seek({ index, fraction })
        }}
        pending={walks.loading}
        walk={leg}
        enabled={
          open &&
          tab === 'Itinerary' &&
          !walks.loading &&
          (!walks.failed || (!!connection && connection.mode !== 'walk'))
        }
        select={(mode) => {
          if (connection)
            commit(chooseMode(plan, day, connection.key, mode), labels[mode] + ' selected for this leg.')
        }}
      />
    )
  }
  useLayoutEffect(() => {
    setCursor(undefined)
  }, [track, canFollow])
  const color = colorFor(day)
  const bill = useMemo(() => costOf(plan), [plan])
  const recordedStop = Object.values(plan.days).some((d) =>
    d.stops.some((stop) => stop.price !== undefined),
  )
  const recordedStay = plan.stays.some((s) => s.rate !== undefined)
  const uncovered = gaps(plan.stays, count)
  const showStays = count > 1
  const unassigned = uncovered.reduce((a, b) => a + b.until - b.from, 0)
  const activeStop = today.stops.findIndex((x) => x.stop.id === target?.id && !!target)
  const date = calendar(plan, day)
  useEffect(() => {
    if (tab === 'Stays') {
      sync({
        ids: plan.stays.flatMap((s) => (s.id ? [s.id] : [])),
        order: [],
        paths: [],
        color: '#1658ed',
      })
      return () => sync()
    }
    const order = mapped.stops.map((a) => a.stop.id)
    const ids = [...order, mapped.start?.id, mapped.end?.id].filter((id): id is string => !!id)
    sync({ ids, order, paths: mapped.paths, color, track, jump: canFollow ? seek : undefined })
    return () => sync()
  }, [mapped, color, sync, tab, plan.stays, track, canFollow, seek])
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0
  }, [form, tab, day, jump])
  useEffect(() => {
    if (!progress && !form && tab === 'Itinerary' && activeStop >= 0)
      scroll.current?.querySelectorAll('.visit')[activeStop]?.scrollIntoView({ block: 'nearest' })
  }, [target, form, tab, activeStop, progress])
  function explainTrip() {
    section('Itinerary')
    setExplaining(true)
    if (scroll.current) scroll.current.scrollTop = 0
  }
  function closeForm() {
    compareTrip(undefined)
    setProgress(undefined)
    setExplaining(false)
    setReviewing(false)
    setRequest(undefined)
    setForm(undefined)
    setJump(false)
    locate()
  }
  function section(t: Tab) {
    closeForm()
    setTab(t)
    setMessage('')
    setDraft('')
  }
  function startOptimizer(input: Omit<RequestView, 'done'>) {
    const done =
      input.request.kind === 'coordinate'
        ? (input.request.delay.after ?? progress?.done ?? 0)
        : input.request.kind === 'detour'
          ? (input.request.after ?? progress?.done ?? 0)
          : 0
    section('Itinerary')
    compareTrip({ ...input, done, resume: input.request.kind === 'detour' ? progress?.done : undefined })
    if (scroll.current) scroll.current.scrollTop = 0
  }
  function visit(n: number) {
    if (!Number.isSafeInteger(n) || n < 1 || n > count) {
      setMessage('Choose a day between 1 and ' + count + '.')
      return
    }
    section('Itinerary')
    changeDay(n)
    overview()
  }
  function commit(next: Plan, text: string, n = day, ref?: Reference) {
    setUndo((h) => [...h.slice(-19), { plan, day }])
    const old = new Set(plan.days[n]?.stops ?? [])
    const updated = (next.days[n]?.stops ?? []).flatMap((s, i) => (old.has(s) ? [] : [i]))
    const memory = ref ?? (updated.length === 1 ? { day: n, index: updated[0] } : next.memory)
    if (memory) next = { ...next, memory }
    change(next)
    setFlight(String(next.flights ?? ''))
    setMessage(text)
    changeDay(n)
    setDraft('')
    closeForm()
    overview()
  }
  function editStop(index?: number, seed?: Item, query?: string) {
    setTab('Itinerary')
    setMessage('')
    setForm({ kind: 'activity', index, seed: seed ? { id: seed.id } : undefined, query })
    const id = seed?.id ?? (index === undefined ? undefined : today.stops[index].stop.id)
    locate(id ? getItem(id) : undefined)
  }
  function stayEditor(from: number, until: number, original?: StayBlock, seed?: Item, query?: string) {
    setTab('Stays')
    setMessage('')
    setForm({
      kind: 'stay',
      original,
      from,
      until,
      seed: seed ? { id: seed.id } : undefined,
      query,
    })
    const id = seed?.id ?? original?.id
    locate(id ? getItem(id) : undefined)
  }
  function anotherStay(seed?: Item, query?: string) {
    if (count === 1) {
      setMessage('Extend your trip in the brief to add an overnight stay.')
      return
    }
    const first = uncovered[0]
    const from = first?.from ?? Math.min(count - 1, Math.max(day, Math.ceil((count - 1) / 2) + 1))
    stayEditor(from, first?.until ?? count, undefined, seed, query)
  }
  function reply() {
    const text = draft.trim()
    if (!text) return
    setRequest(undefined)
    setDraft('')
    if (
      /^(?:please )?(?:explain|summarize|break down|walk me through)(?: my| the| this| our)?(?: trip| itinerary| plan| day| it)?[.!?]?$/i.test(
        text,
      )
    )
      return explainTrip()
    const match = text.match(/^(?:(?:go to|show me|show|jump to)\s+)?day\s*(\d+)[.!]?$/i)
    if (match) return visit(+match[1])
    if (/^next day$/i.test(text)) return visit(day + 1)
    if (/^(?:previous|last) day$/i.test(text)) return visit(day - 1)
    if (
      /^(?:(?:please|ai) )?(?:review|check)(?: my| the| this)?(?: trip| itinerary| day| plan)?[.!]?$/i.test(
        text,
      )
    ) {
      section('Itinerary')
      setReviewing(true)
      return
    }
    if (/^(?:my |show )?(budget|costs?|expenses)$/i.test(text)) return section('Budget')
    if (/^(?:my |show )?(hotels?|stays?|lodging)$/i.test(text) && showStays) return section('Stays')
    if (/^(add |find )?(a |another )?hotel\b/i.test(text) && !/\bnights?\b/i.test(text))
      return anotherStay(undefined, text.replace(/^(add |find )?(a |another )?hotel\s*/i, ''))
    if (
      !usingCloud &&
      !/\b(?:nearby|then|my|and|also|another way|route|detour|re-?route)\b/i.test(text) &&
      /^(?:find|show me)\s+/i.test(text)
    )
      return editStop(undefined, undefined, text.replace(/^(?:find|show me)\s+(?:an? )?/i, ''))
    askTrip(text)
  }
  function askTrip(text: string) {
    setMessage('')
    setRequest({
      source: plan,
      day,
      text,
      cloud: usingCloud,
      selected: target?.id,
      memory: plan.memory,
      pending: assistant ? pendingPreview.current : undefined,
    })
  }
  function returnToInput(value: string) {
    setRequest(undefined)
    setDraft(value)
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }))
  }
  function stayButton(s: StayBlock, prefix: string) {
    return (
      <button
        className="stay-anchor"
        onClick={() => {
          if (s.id) locate(getItem(s.id))
          else stayEditor(s.from, s.until, s)
        }}
      >
        <BedDouble size={17} />
        <span>
          <em>{prefix}</em>
          {nameOf(s)}
        </span>
        <ChevronRight size={15} />
      </button>
    )
  }
  function openJump() {
    setJumpTo(String(day))
    setTitle(plan.title)
    setJump(true)
    setForm(undefined)
    setMessage('')
  }
  const extra = target && !form && !jump
  const overspent = (bill.remaining ?? 0) < 0
  const manualNotes = [
    p.must,
    p.avoid && 'Avoid ' + p.avoid,
    p.diet,
    p.access,
    p.notes !== 'None' && p.notes,
  ].filter(Boolean)
  const panel = {
    className: 'planner panel-bg itinerary',
    hidden: !open,
    'aria-label': 'Chicago itinerary',
    style: { '--accent': color } as CSSProperties,
  }
  const composer = (
    <>
      {providers.length > 0 && (
        <div className="cloud-setting edit-cloud">
          <button aria-pressed={usingCloud} onClick={() => setCloud(!cloud)}>
            <Cloud size={14} />
            {usingCloud ? 'AI on' : 'Use AI'}
          </button>
          <span>
            {usingCloud
              ? 'Requests, interests and public stops go to '
              : 'Plan and explain public stops with '}
            {providers.join(' or ')}.
          </span>
        </div>
      )}
      <form
        className="composer edit-composer"
        onSubmit={(e) => {
          e.preventDefault()
          reply()
        }}
      >
        <button
          type="button"
          aria-label="See example trip edits"
          title="Try an edit"
          onClick={() => askTrip('')}
        >
          <Sparkles size={17} />
        </button>
        <input
          ref={input}
          aria-label="Quick trip actions"
          placeholder={
            activeStop >= 0
              ? 'Ask about stop ' + (activeStop + 1) + '…'
              : 'Edit this trip or plan a new one…'
          }
          maxLength={wordLimit}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button disabled={!draft.trim()} aria-label="Send trip request">
          <ArrowUp size={18} />
        </button>
      </form>
    </>
  )
  if (assistant && open)
    return (
      <section {...panel}>
        <SheetGrip />
        <TripAssistant
          key={assistant.text}
          session={assistant}
          onOptimize={startOptimizer}
          onAdjust={(change) => {
            section('Itinerary')
            setProgress({ done: change.after ?? progress?.done ?? 0, change })
          }}
          onExplain={explainTrip}
          onPlan={(fresh, proposal) => {
            if (!planRequest(assistant.text, fresh, proposal)) returnToInput(assistant.text)
          }}
          onClose={() => setRequest(undefined)}
          onDraft={returnToInput}
          onPreview={rememberPreview}
          onApply={(result) => {
            if (plan !== assistant.source || day !== assistant.day) return
            setTab(result.hotel ? 'Stays' : 'Itinerary')
            const ref = result.reference
            commit(
              result.plan,
              (result.steps ? 'Changes applied. ' : 'Change applied. ') +
                result.scope +
                '.' +
                (ref
                  ? ' “It” refers to ' + nameOf(result.plan.days[ref.day].stops[ref.index]) + '.'
                  : ''),
              result.focus,
              ref,
            )
          }}
          onMinimize={() => {
            setRequest(undefined)
            minimize()
          }}
        />
        <div className="trip-bottom">{composer}</div>
      </section>
    )
  return (
    <section {...panel}>
      <SheetGrip />
      <div className="trip-top">
        <button className="icon" onClick={brief} title="Trip brief" aria-label="Trip brief">
          <ChevronLeft size={20} />
        </button>
        <button className="trip-title" onClick={openJump} aria-label="Trip name and day">
          <b>{plan.title}</b>
          <Pencil size={12} />
        </button>
        {undo.length > 0 && !form && !jump && (
          <button
            className="icon"
            aria-label="Undo trip change"
            title="Undo trip change"
            onClick={() => {
              const prev = undo.at(-1)!
              compareTrip(undefined)
              setProgress(undefined)
              setReviewing(false)
              change(prev.plan)
              changeDay(prev.day)
              setFlight(String(prev.plan.flights ?? ''))
              setUndo(undo.slice(0, -1))
              setMessage('Undone.')
              overview()
            }}
          >
            <Undo2 size={16} />
          </button>
        )}
        <button
          className="lib-trigger"
          aria-label="My trips"
          title="My trips"
          disabled={!!form || jump}
          onClick={library}
        >
          <FolderOpen size={17} />
          <span>My trips</span>
        </button>
        <button
          className="trip-save"
          disabled={!!form || jump}
          aria-label="Save trip"
          title={saved ? 'Autosaved on this device' : 'Save trip now'}
          onClick={() => {
            setMessage('')
            save()
          }}
        >
          {saved ? <Check size={15} /> : <Bookmark size={15} />}
          <span>{saved ? 'Saved' : 'Save'}</span>
        </button>
        <button
          className="icon"
          aria-label="Minimize planner"
          title="Minimize planner"
          onClick={minimize}
        >
          <Minus size={19} />
        </button>
      </div>
      {!form && !jump && (
        <div className="trip-tabs">
          {tabs.map((t, i) => {
            if (t === 'Stays' && !showStays) return null
            const Icon = [CalendarDays, BedDouble, Wallet][i]
            return (
              <button key={t} aria-label={t} aria-pressed={tab === t} onClick={() => section(t)}>
                <Icon size={15} />
                {t}
                {t === 'Stays' && plan.stays.length > 1 && <b>{plan.stays.length}</b>}
                {t === 'Budget' && overspent && <b className="trip-warn">!</b>}
              </button>
            )
          })}
        </div>
      )}
      <div className="trip-scroll" ref={scroll}>
        {jump ? (
          <form
            className="trip-form"
            onSubmit={(e) => {
              e.preventDefault()
              if (!title.trim() || /[<>]/.test(title)) {
                setMessage('Use a short name without angle brackets.')
                return
              }
              visit(+jumpTo)
              if (plan.title !== title.trim())
                commit({ ...plan, title: title.trim() }, 'Trip renamed.', +jumpTo)
            }}
          >
            <h2>Which day shall we explore?</h2>
            <label>
              Trip name
              <input required value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <DayInput label={'Go to day · 1 to ' + count} p={plan} n={jumpTo} set={setJumpTo} />
            <p>Change your trip length, dates or preferences in the brief.</p>
            <button type="submit" className="primary">
              Go to day {jumpTo}
            </button>
            <div className="options">
              <button type="button" onClick={brief}>
                Edit trip brief
              </button>
              <button type="button" onClick={closeForm}>
                Cancel
              </button>
            </div>
          </form>
        ) : form ? (
          <EditPlace
            plan={plan}
            day={day}
            view={form}
            scheduled={
              form.kind === 'activity' && form.index !== undefined && !walks.loading
                ? today.stops[form.index]?.time
                : undefined
            }
            target={target}
            commit={commit}
            back={closeForm}
            focus={locate}
          />
        ) : tab === 'Itinerary' ? (
          <>
            {optimizer && routePreview?.day ? (
              <div className="day-nav">
                <b>
                  Preview · Day {routePreview.day} · {calendar(plan, routePreview.day)}
                </b>
              </div>
            ) : (
              <div className="day-nav">
                <button
                  className="icon"
                  aria-label="Previous day"
                  disabled={day === 1}
                  onClick={() => visit(day - 1)}
                >
                  <ChevronLeft size={19} />
                </button>
                <button className="day-heading" onClick={openJump} aria-label="Jump to day">
                  <b>
                    Day {day} <span>of {count}</span>
                  </b>
                  <em>{date || p.pace + ' pace'}</em>
                </button>
                <button
                  className="icon"
                  aria-label="Next day"
                  disabled={day >= count}
                  onClick={() => visit(day + 1)}
                >
                  <ChevronRight size={19} />
                </button>
              </div>
            )}
            {cursor && track[cursor.index] ? (
              <RoutePlayer
                track={track}
                jump={cursor}
                trace={map.trace}
                close={() => {
                  setCursor(undefined)
                  overview()
                }}
              />
            ) : null}
            {optimizer ? (
              <div hidden={!!cursor}>
                <OptimizeTrip
                  mapView={mapView}
                  jump={(slot) => {
                    const index = slots.get(slot)
                    if (index !== undefined) seek({ index, fraction: 0 })
                  }}
                  plan={plan}
                  day={day}
                  view={optimizer}
                  apply={(next, text, done) => {
                    commit(next, text)
                    if (optimizer.resume !== undefined) setProgress({ done })
                  }}
                  close={() => {
                    closeForm()
                    if (optimizer.resume !== undefined) setProgress({ done: optimizer.resume })
                  }}
                  edit={() => {
                    closeForm()
                    returnToInput(optimizer.prompt ?? '')
                  }}
                />
              </div>
            ) : cursor ? null : progress ? (
              walks.loading ? (
                <p role="status">Loading your next leg…</p>
              ) : (
                <TravelMode
                  visible={open}
                  plan={plan}
                  day={day}
                  today={today}
                  progress={progress}
                  reroute={(request) =>
                    startOptimizer({
                      request: { ...request, slot: request.slot ?? progress.done },
                      origin: 'On device',
                    })
                  }
                  leg={track[slots.get(progress.done) ?? -1]}
                  update={(s) => {
                    setProgress(s)
                    if (scroll.current) scroll.current.scrollTop = 0
                  }}
                  jump={(fraction) => {
                    const index = slots.get(progress.done)
                    if (index !== undefined) seek({ index, fraction })
                  }}
                  show={(id) => locate(getItem(id))}
                  commit={(next, message) => {
                    commit(next, message)
                    setProgress({ done: progress.done })
                    if (scroll.current) scroll.current.scrollTop = 0
                  }}
                />
              )
            ) : (
              <>
                <div className="day-controls">
                  <TimeOptions
                    key={day}
                    value={today.timing}
                    plan={plan}
                    day={day}
                    travel={p.travel}
                    save={(timing, scope, travel, routing) => {
                      if (scope === 'trip') {
                        const next = routing ? setRouting(plan, routing) : plan
                        commit(
                          {
                            ...next,
                            profile: { ...next.profile, timing, ...(travel ? { travel } : {}) },
                          },
                          'Updated the trip schedule. Custom days keep their own hours.',
                        )
                      } else {
                        const current = plan.days[day] ?? { stops: [] }
                        commit(
                          {
                            ...plan,
                            days: {
                              ...plan.days,
                              [day]: {
                                ...current,
                                edited: true,
                                timing: scope === 'reset' ? undefined : timing,
                              },
                            },
                          },
                          scope === 'reset' ? 'Using trip hours.' : 'Updated day ' + day + '.',
                        )
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="time-toggle"
                    aria-expanded={explaining}
                    onClick={() => (explaining ? setExplaining(false) : explainTrip())}
                  >
                    Explain trip
                  </button>
                  <button
                    type="button"
                    className="time-toggle"
                    aria-expanded={reviewing}
                    disabled={walks.loading}
                    onClick={() => {
                      setExplaining(false)
                      setReviewing(!reviewing)
                    }}
                  >
                    <Sparkles size={14} />
                    Review trip
                  </button>
                </div>
                {open && !walks.loading && guideReady !== undefined && (
                  <DayTools
                    key={day}
                    onTravel={() => {
                      setExplaining(false)
                      setReviewing(false)
                      setProgress({ done: 0 })
                      if (scroll.current) scroll.current.scrollTop = 0
                    }}
                    plan={plan}
                    day={day}
                    today={today}
                    commit={commit}
                    otherOpen={explaining || reviewing}
                    onOpen={() => {
                      setExplaining(false)
                      setReviewing(false)
                    }}
                  />
                )}
                {travelSummary(p.travel) && (
                  <p className="trip-small travel-note">{travelSummary(p.travel)}</p>
                )}
                {explaining && open && guideReady !== undefined && (
                  <TripStory
                    key={day}
                    plan={plan}
                    day={day}
                    route={
                      advice && (
                        <div className="route-advice">
                          <strong>Getting around on day {day}</strong>
                          <p>{advice.totals}</p>
                          {alternative && slots.has(advice.slot) && (
                            <b>To {track[slots.get(advice.slot)!].to}</b>
                          )}
                          {advice.note && <p>{advice.note}</p>}
                          {alternative && (
                            <>
                              <p>
                                To{' '}
                                {alternative.mode === 'least'
                                  ? 'walk less'
                                  : alternative.mode === 'fewest'
                                    ? 'change less often'
                                    : alternative.mode === 'cheapest'
                                      ? 'lower the fare'
                                      : 'get there sooner'}
                                , try {alternative.lines}. Expect {alternative.facts}.
                              </p>
                              <button
                                className="small-action"
                                onClick={() => {
                                  setExplaining(false)
                                  commit(
                                    chooseMode(plan, day, alternative.key, alternative.mode),
                                    labels[alternative.mode] + ' selected for this leg.',
                                  )
                                }}
                              >
                                {alternative.mode === 'least'
                                  ? 'Use the shorter walk'
                                  : alternative.mode === 'fewest'
                                    ? 'Use fewer transfers'
                                    : alternative.mode === 'cheapest'
                                      ? 'Use the lower fare'
                                      : 'Use the faster option'}
                              </button>
                            </>
                          )}
                          {slots.has(advice.slot) && (
                            <button
                              className="small-action"
                              onClick={() => seek({ index: slots.get(advice.slot)!, fraction: 0 })}
                            >
                              {alternative ? 'See current route' : 'See longest leg'}
                            </button>
                          )}
                        </div>
                      )
                    }
                    add={(n, id) => {
                      visit(n)
                      editStop(undefined, getItem(id))
                    }}
                    ai={usingCloud}
                    close={() => setExplaining(false)}
                    focus={(n, id) => {
                      visit(n)
                      locate(getItem(id))
                    }}
                  />
                )}
                {reviewing && open && !walks.loading && (
                  <Review
                    optimize={() =>
                      startOptimizer({ request: { kind: 'balance' }, origin: 'On device' })
                    }
                    key={day}
                    plan={plan}
                    day={day}
                    today={today}
                    commit={commit}
                    ai={usingCloud}
                    close={() => setReviewing(false)}
                    focus={(f) => {
                      setReviewing(false)
                      if (f.day === day && f.index !== undefined) editStop(f.index)
                      else if (f.day) visit(f.day)
                      else if (f.key === 'flexible') brief()
                      else section('Budget')
                    }}
                  />
                )}
                <div className="day-summary">
                  <Sparkles size={15} />
                  <span>
                    {walks.loading
                      ? 'Finding routes for this day…'
                      : today.stops.length
                        ? plan.days[day].edited
                          ? 'Your edits are in. '
                          : p.pace === 'Relaxed'
                            ? 'I left some room between stops. '
                            : p.pace === 'Packed'
                              ? 'I kept the breaks short. '
                              : 'Here’s a first pass at your day. '
                        : today.timing.end + today.timing.flex - today.timing.start < 45
                          ? 'I kept this day open for travel. '
                          : 'No stops yet. '}
                    {!walks.loading &&
                      !today.stops.length &&
                      today.timing.end + today.timing.flex - today.timing.start >= 45 && (
                        <button
                          type="button"
                          className="route-open"
                          disabled={guideReady === undefined}
                          onClick={() => {
                            const next = fillOpenDay(plan, day)
                            if (next === plan)
                              setMessage(
                                'I couldn’t fit any more places. Try changing the hours or adding a stop.',
                              )
                            else {
                              setExplaining(false)
                              commit(next, 'Planned day ' + day + '. You can undo this change.')
                            }
                          }}
                        >
                          Plan day {day}
                        </button>
                      )}
                    {!walks.loading && themeNote(p, plan.days[day], day)}
                    {!walks.loading && today.minutes > 0 && (
                      <b>
                        ~{today.minutes} min {today.mixed ? 'travel' : 'walking'}
                        {today.missing ? ' on known legs' : ''}.{' '}
                        {today.missing
                          ? ''
                          : 'Finish around ' +
                            clock(today.finish) +
                            (today.flexUsed ? ' with flex.' : '.')}
                      </b>
                    )}
                  </span>
                </div>
                {!walks.loading && walks.failed && (
                  <div role="status" className="trip-warn">
                    Some routes didn’t load.{' '}
                    <button className="route-open" onClick={walks.retry}>
                      {today.mixed ? 'Retry routes' : 'Retry walks'}
                    </button>
                  </div>
                )}
                {track.length > 0 && (
                  <div className="route-actions">
                    <button className="route-open" onClick={() => seek({ index: 0, fraction: 0 })}>
                      <Route size={15} />
                      Follow route
                      <ChevronRight size={14} />
                    </button>
                    <button
                      className="route-open"
                      onClick={() => seek({ index: 0, fraction: 0, play: true })}
                    >
                      <Play size={14} fill="currentColor" />
                      Preview day
                    </button>
                  </div>
                )}
              </>
            )}
            {!progress && !optimizer && (
              <>
                {today.late && !walks.loading && (
                  <p className="trip-warn">
                    This day runs past your finish window. Move a stop or adjust your schedule.
                  </p>
                )}
                {today.longWalk && (
                  <p className="trip-warn">
                    One leg includes over {p.maxWalk ?? 10} minutes of walking. Compare the options
                    below.
                  </p>
                )}
                {(today.conflict || today.stops.some((s) => s.warnings.length > 0)) && (
                  <p className="trip-warn">
                    {today.conflict
                      ? 'You’d reach your hotel after midnight.'
                      : 'Check the marked stops for conflicts.'}
                  </p>
                )}
                {today.start && stayButton(today.start, 'Start at')}
                <div className="timeline">
                  {today.stops.map(({ stop, time, warnings, hours }, i) => {
                    const name = nameOf(stop)
                    return (
                      <div
                        className="visit"
                        key={i}
                        data-active={!!target && target.id === stop.id}
                        onDragOver={(e) => {
                          if (dragging.current !== null) e.preventDefault()
                        }}
                        onDrop={(e) => {
                          e.preventDefault()
                          const source = dragging.current
                          if (source !== null && source !== i && !today.stops[source]?.stop.locked)
                            commit(moveStop(plan, day, source, day, i), 'Order updated.')
                          dragging.current = null
                        }}
                      >
                        {(i > 0 || today.start) && legOptions(i)}
                        <div className="visit-body">
                          <span className="num">{i + 1}</span>
                          <button
                            className="visit-label"
                            aria-label={'Locate stop ' + (i + 1) + ' ' + name}
                            onClick={() => (stop.id ? locate(getItem(stop.id)) : editStop(i))}
                          >
                            <em>
                              {stop.locked ? 'Locked · ' : ''}
                              {clock(time)} · {stop.duration} min
                              {stop.waitAfter ? ' · ' + stop.waitAfter + ' min delay after' : ''}
                              {stop.price !== undefined
                                ? ' · ' + cash(stop.price, plan) + (stop.perPerson ? ' each' : '')
                                : ''}
                            </em>
                            <strong>{name}</strong>
                            <span>
                              {stopDetail(stop)}
                              {stop.id ? '' : ' · Off map'}
                            </span>
                            {hours && <span className="hours-line">{hours}</span>}
                            {warnings.map((x) => (
                              <span className="trip-warn" key={x}>
                                {x}
                              </span>
                            ))}
                          </button>
                          <button
                            className="icon"
                            onClick={() => editStop(i)}
                            aria-label={'Edit stop ' + (i + 1)}
                            title="Edit or move stop"
                          >
                            <Pencil size={15} />
                          </button>
                          <span
                            className="handle"
                            title="Drag to reorder"
                            draggable={!stop.locked}
                            hidden={!!stop.locked}
                            onDragStart={(e) => {
                              dragging.current = i
                              e.dataTransfer.effectAllowed = 'move'
                              e.dataTransfer.setData('text/plain', String(i))
                            }}
                            onDragEnd={() => (dragging.current = null)}
                          >
                            <GripVertical size={16} />
                          </span>
                        </div>
                        {activeStop === i && stop.id && (
                          <VisitCard
                            key={stop.id}
                            item={getItem(stop.id)}
                            plan={plan}
                            day={day}
                            edit={() => editStop(i)}
                          />
                        )}
                      </div>
                    )
                  })}
                </div>
                {today.end && (
                  <>
                    {(today.stops.length > 0 || (today.start && today.start !== today.end)) &&
                      legOptions(today.stops.length)}
                    {stayButton(today.end, today.end === today.start ? 'Return to' : 'Stay tonight')}
                  </>
                )}
                {day < count && !today.end && (
                  <button
                    className="text-action"
                    onClick={() =>
                      stayEditor(
                        day,
                        uncovered.find((g) => g.from <= day && day < g.until)?.until ?? day + 1,
                      )
                    }
                  >
                    <BedDouble size={16} />
                    Add tonight’s stay
                  </button>
                )}
                <button className="next" onClick={() => editStop()}>
                  <Plus size={16} />
                  Add a stop
                </button>
                <p className="trip-small">
                  Suggested times only. Check hours, access and any dietary needs. Walks are approximate
                  and may include stairs. Drive and bike times use typical speeds. Train times use a
                  saved schedule. Check live conditions before leaving.
                </p>
                {manualNotes.length > 0 && <p>For you to check · {manualNotes.join(' · ')}</p>}
                <button className="text-action" onClick={brief}>
                  Edit dates & preferences
                </button>
              </>
            )}
          </>
        ) : tab === 'Stays' ? (
          <>
            <h2>Where will you stay?</h2>
            <p>
              {count - 1} {count === 2 ? 'night' : 'nights'} ·{' '}
              {unassigned ? unassigned + ' unassigned' : 'All nights covered'}. Choose one base or split
              your stay. Rates and availability aren’t verified.
            </p>
            {p.hotel && p.hotel !== 'Split my stay' && p.hotel !== 'Flexible' && (
              <p>Your preference · {p.hotel}. Check the match before booking.</p>
            )}
            {plan.stays.map((s) => (
              <div key={s.from} className="stay-block">
                <button
                  className="stay-name"
                  onClick={() => (s.id ? locate(getItem(s.id)) : stayEditor(s.from, s.until, s))}
                >
                  <small>{spanText(s.from, s.until)}</small>
                  <strong>{nameOf(s)}</strong>
                  {date && (
                    <span>
                      {calendar(plan, s.from)} – {calendar(plan, s.until)}
                    </span>
                  )}
                  <span>
                    {s.rate === undefined ? 'Rate unknown' : cash(s.rate, plan) + ' / night'}
                    {s.id ? '' : ' · Off map'}
                  </span>
                </button>
                <div className="options">
                  <button onClick={() => stayEditor(s.from, s.until, s)}>
                    <Pencil size={13} />
                    Edit stay
                  </button>
                  {s.until - s.from > 1 && (
                    <button
                      onClick={() => stayEditor(s.from + Math.ceil((s.until - s.from) / 2), s.until)}
                    >
                      Split stay
                    </button>
                  )}
                  <button onClick={() => visit(s.from)}>View day {s.from}</button>
                </div>
              </div>
            ))}
            {uncovered.map((g) => (
              <button
                className="pick-line emphasis"
                key={g.from}
                onClick={() => stayEditor(g.from, g.until)}
              >
                <Plus size={16} />
                Assign {spanText(g.from, g.until).toLowerCase()}
              </button>
            ))}
            <button className="primary" onClick={() => anotherStay()}>
              <Plus size={16} />
              {plan.stays.length ? 'Add another hotel' : 'Choose a hotel'}
            </button>
            <p>
              Check-in starts a stay. Checkout is the morning you leave. You can change hotels on that
              same day.
            </p>
          </>
        ) : (
          <>
            <h2>How’s the budget looking?</h2>
            <p>
              {p.travelers === 1 ? 'Solo trip' : p.travelers + ' travelers'} · {currency} ·{' '}
              {typeof p.budget === 'number' ? cash(p.budget, plan) + ' trip budget' : 'Flexible budget'}
            </p>
            <div className="spend">
              <em>Known costs</em>
              <strong>{cash(bill.total, plan)}</strong>
              {bill.remaining !== undefined && (
                <b className={overspent ? 'trip-warn' : ''}>
                  {cash(Math.abs(bill.remaining), plan)}{' '}
                  {overspent ? 'over budget' : 'left before unknown costs'}
                </b>
              )}
              {bill.missing > 0 && (
                <p>
                  Missing prices for {bill.missing} {bill.missing === 1 ? 'item' : 'items'}, including
                  any unpriced nights in your budget.
                </p>
              )}
            </div>
            {citywide?.routing?.bus && <TransitBudget plan={plan} />}
            <Spending plan={plan} day={day} commit={commit} />
            <button className="pick-line" onClick={() => section('Itinerary')}>
              <CalendarDays size={16} />
              <span>Stops & meals</span>
              {recordedStop ? cash(bill.activities, plan) : 'Unknown'}
              <ChevronRight size={15} />
            </button>
            {showStays && (
              <button className="pick-line" onClick={() => section('Stays')}>
                <BedDouble size={16} />
                <span>Hotels{p.lodging === false ? ' · excluded' : ''}</span>
                {recordedStay ? cash(bill.lodging, plan) : 'Unknown'}
                <ChevronRight size={15} />
              </button>
            )}
            {p.flights ? (
              <form
                className="trip-form"
                onSubmit={(e) => {
                  e.preventDefault()
                  commit({ ...plan, flights: amount(flight) }, 'Flight costs updated.')
                }}
              >
                <PriceInput
                  value={flight}
                  set={setFlight}
                  label={'Flights for everyone · ' + currency}
                />
                <button className="text-action" type="submit">
                  Apply flight cost
                </button>
              </form>
            ) : (
              <p>Flights are outside this total.</p>
            )}
            <p>
              Use the pencil on a stop to enter its price.{' '}
              {showStays ? 'Add a nightly group rate under Stays. ' : ''}Unknown expenses aren’t
              included.
            </p>
            <button className="text-action" onClick={brief}>
              Edit budget & preferences
            </button>
          </>
        )}
      </div>
      <div className="trip-bottom">
        {(error || message || notice) && (
          <div role="status" className="trip-note">
            {error || message || notice}
          </div>
        )}
        {extra ? (
          <div className="map-choice">
            <MapPin size={16} />
            <strong>{target.name}</strong>
            <button
              className="text-action"
              onClick={() => {
                if (target.kind === 'hotel') {
                  const s =
                    plan.stays.find((x) => x.id === target.id && x.from <= day && x.until >= day) ??
                    plan.stays.find((x) => x.id === target.id)
                  if (s) stayEditor(s.from, s.until, s)
                  else anotherStay(target)
                } else if (activeStop >= 0) editStop(activeStop)
                else editStop(undefined, target)
              }}
            >
              {target.kind === 'hotel' ? 'Stay' : activeStop >= 0 ? 'Edit' : 'Add'}
            </button>
            <button className="icon" aria-label="Clear map selection" onClick={() => locate()}>
              <X size={16} />
            </button>
          </div>
        ) : null}
        {!form && !jump && composer}
      </div>
    </section>
  )
}
