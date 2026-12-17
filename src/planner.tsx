import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { SheetGrip } from './SheetGrip.tsx'
import { TravelDefaults } from './TravelDefaults.tsx'
import {
  ArrowUp,
  Sparkles,
  Check,
  Minus,
  RotateCcw,
  Undo2,
  Pencil,
  ListChecks,
  BedDouble,
  Map,
  CalendarDays,
  Cloud,
  X,
  Bookmark,
  FolderOpen,
} from 'lucide-react'
import { chicagoDate } from '../shared/stay.ts'
import { interests, validTrip, wordLimit, type Trip, type Topic } from '../shared/profile.ts'
import { combinePreferences, localScope, type Proposal } from './conversation.ts'
import { interpret, mergeTrip, nextTopic } from './preferences.ts'
import { choices, question, recap, rows, when } from './questions.ts'
import { configured, hasBackend, privateReply, readWithAI } from './plannerAI.ts'
import './planner.css'
import { TimeOptions } from './TimeOptions.tsx'
import { timingFor } from '../shared/timing.ts'
import { TripEditor, type MapControls } from './TripEditor.tsx'
import { loadGuide } from './guide.ts'
import { createPlan, themePreview, groupPreview, newActivities } from './itinerary.ts'
import { blank, current, removeTrip, restorePins, type Journey } from './trips.ts'
import { useAutosave } from './useAutosave.ts'
import { TripLibrary } from './TripLibrary.tsx'

type RequestStart = { proposal?: Proposal; text: string; cloud: boolean; providers: string[] }
type Turn = { p: Trip; q: Topic; answer?: string; summary?: string; origin?: string }
function initial() {
  try {
    const trip = current(localStorage)
    if (trip) {
      restorePins(trip)
      return trip
    }
  } catch {
    /* A damaged entry must not prevent a new session. */
  }
  return blank()
}
function opening(loaded: Journey): Turn[] {
  if (!Object.keys(loaded.profile).length) return [{ p: {}, q: 'intro' }]
  const p = { ...loaded.profile }
  if (!loaded.plan && p.start && p.start !== 'Flexible' && p.start < chicagoDate()) delete p.start
  return [{ p, q: nextTopic(p), summary: 'Welcome back. I’ve opened your saved trip.' }]
}
type Props = {
  library: boolean
  setLibrary: (value: boolean) => void
  map: MapControls
  open: boolean
  minimize: () => void
  onProgress: (label: string) => void
  browse: (tab: 'Explore' | 'Hotels') => void
}
function preparing(p: Trip, q: Topic) {
  const copy = { ...p }
  if (q === 'scope') {
    delete copy.flights
    if (copy.hotel !== 'Already arranged') delete copy.lodging
  }
  if (q === 'travel') {
    delete copy.transport
    delete copy.walking
    delete copy.routeBy
    delete copy.maxWalk
    delete copy.noDrive
  }
  if (q === 'notes') {
    delete copy.notes
    delete copy.diet
    delete copy.access
    delete copy.must
    delete copy.avoid
  }
  if (q === 'hotel' && copy.hotel === 'Already arranged') delete copy.lodging
  return copy
}
export function Planner(props: Props) {
  const [loaded, setLoaded] = useState(initial)
  const [start, setStart] = useState<RequestStart>()
  return (
    <Workspace
      {...props}
      key={loaded.id + ':' + loaded.updated}
      loaded={loaded}
      start={start}
      load={(item, request) => {
        setStart(request)
        props.setLibrary(false)
        setLoaded(item)
        props.map.locate()
        if (item.plan) props.map.overview()
      }}
    />
  )
}
function Workspace({
  open,
  minimize,
  onProgress,
  browse,
  map,
  library,
  setLibrary,
  loaded,
  load,
  start,
}: Props & {
  loaded: Journey
  start?: RequestStart
  load: (item: Journey, request?: RequestStart) => void
}) {
  const [turns, setTurns] = useState(() => opening(loaded))
  const [plan, setPlan] = useState(loaded.plan)
  const [show, setShow] = useState(
    !!loaded.plan && JSON.stringify(loaded.plan.profile) === JSON.stringify(loaded.profile),
  )
  const [day, setDay] = useState(loaded.day ?? 1)
  const [shrink, setShrink] = useState(false)
  const [edit, setEdit] = useState<Topic>()
  const [brief, setBrief] = useState(false)
  const [draft, setDraft] = useState(start?.text ?? '')
  const [tags, setTags] = useState<string[]>([])
  const [notice, setNotice] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [providers, setProviders] = useState<string[]>(start?.providers ?? [])
  const [cloud, setCloud] = useState(start?.cloud ?? false)
  const [busy, setBusy] = useState(false)
  const [guide, setGuide] = useState<boolean>()
  useEffect(() => {
    if (open) void loadGuide().then(setGuide)
  }, [open])
  const last = turns[turns.length - 1],
    p = last.p
  const q = edit ?? (brief ? 'review' : last.q)
  const complete = nextTopic(p) === 'review',
    review = q === 'review'
  const base = edit ? preparing(p, edit) : p
  const chat = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const pending = useRef<AbortController | null>(null)
  const resume = useRef<HTMLElement | null>(null)
  const autosave = useAutosave(loaded, p, plan, day)
  const { saved } = autosave
  function openLibrary() {
    autosave.flush()
    setLibrary(true)
  }
  function newTrip(text: string, proposal?: Proposal) {
    if (!autosave.flush()) return false
    const item = blank()
    const themes = proposal?.change.wishes?.map((w) => w.theme) ?? proposal?.change.interests
    item.title = themes?.length
      ? (themes[0][0].toUpperCase() + themes[0].slice(1) + (themes.length > 1 ? ' & more' : '')).slice(
          0,
          90,
        )
      : 'Chicago getaway'
    load(item, { text, proposal, cloud: cloud && q !== 'notes', providers })
    return true
  }
  const begin = useEffectEvent(() => {
    if (start?.text) void submit(start.text, true, start.proposal)
  })
  useEffect(() => {
    if (!start) return
    // Skip React's discarded initial mount without sending a second AI request.
    const timer = window.setTimeout(begin, 0)
    return () => window.clearTimeout(timer)
  }, [start])
  const active = turns.length > 1 || !!turns[0].summary
  useEffect(() => {
    onProgress(complete ? 'My trip' : active ? 'Resume trip' : 'Plan my trip')
  }, [active, complete, onProgress])
  useEffect(() => {
    if (!open || library) return
    let alive = true
    if (hasBackend)
      configured().then((list) => {
        if (alive) setProviders(list)
      })
    if (!show && document.activeElement instanceof HTMLElement) resume.current = document.activeElement
    if (!show && matchMedia('(pointer:fine)').matches) field.current?.focus({ preventScroll: true })
    return () => {
      alive = false
    }
  }, [open, show, library])
  useEffect(() => () => pending.current?.abort(), [])
  useLayoutEffect(() => {
    const box = chat.current
    if (!box || !open) return
    box.scrollTop = review || q === 'intro' || q === 'interests' ? 0 : box.scrollHeight
    if (q === 'interests' || (last.p.wishes && last.summary && !review)) {
      const question = box.querySelector<HTMLElement>('.current-question')
      if (question) box.scrollTop = Math.max(0, question.offsetTop - 12)
    }
  }, [turns, q, open, review, busy, confirm, edit, notice, show])
  useLayoutEffect(() => {
    const el = field.current
    if (el && open) {
      el.style.height = 'auto'
      el.style.height = Math.min(el.scrollHeight, 88) + 'px'
    }
  }, [draft, open, q])
  function clearUI() {
    setEdit(undefined)
    setShrink(false)
    setBrief(false)
    setDraft('')
    setTags([])
    setNotice('')
    setConfirm(false)
  }
  function update(answer: string, change: Trip, origin?: string, typed = false) {
    const updated = mergeTrip(
      base,
      change,
      q === 'interests' || (typed && /\binstead of\b|\breplace (?:my )?interests\b/i.test(answer)),
    )
    if (!validTrip(updated)) {
      setNotice('I couldn’t read that. Try a short answer or one of the choices.')
      return
    }
    const idea = typed && change.theme ? themePreview(updated) : undefined
    const next = idea === '' && q === 'intro' ? 'interests' : nextTopic(updated)
    if (typed && JSON.stringify(updated) === JSON.stringify(p) && next === q) {
      setNotice('I already have that detail. Try a different answer or use the choices.')
      return
    }
    const summary =
      typed && change.wishes
        ? groupPreview(updated)
        : idea !== undefined
          ? idea
            ? 'I’d suggest ' + idea + '.'
            : 'I couldn’t verify a direct match in my Chicago guide. Let’s try related activities.'
          : typed
            ? recap(updated, change)
            : answer === 'Weekend for two'
              ? 'A weekend together sounds lovely.'
              : answer === 'Solo day trip'
                ? 'Let’s make the most of your day.'
                : answer === 'Guide me'
                  ? 'Let’s start with the basics.'
                  : ''
    setTurns((history) => [...history.slice(-49), { p: updated, q: next, answer, summary, origin }])
    clearUI()
  }
  async function submit(input = draft, fromEditor = false, proposal?: Proposal) {
    const value = input.trim()
    if (!value || busy) return
    if (/[<>]/.test(value)) {
      setNotice('Please use plain text without angle brackets.')
      return
    }
    setNotice('')
    if (!fromEditor && q !== 'intro' && localScope(value) === 'new') {
      newTrip(value)
      return
    }
    const today = chicagoDate()
    const local = interpret(value, q, base, today)
    if (local.warning) {
      setNotice(local.warning)
      return
    }
    let change = local.change
    let origin = ''
    if (proposal) {
      change = combinePreferences(change, proposal.change)
      origin = proposal.provider
    } else if (cloud && providers.length && privateReply(value, q)) origin = 'Kept on device'
    else if (
      cloud &&
      providers.length &&
      /[a-zA-Z]{2,}/.test(value) &&
      (q === 'intro' ||
        q === 'interests' ||
        value.split(/\s+/).length >= 3 ||
        !Object.keys(change).length)
    ) {
      const controller = new AbortController()
      pending.current = controller
      setBusy(true)
      try {
        const result = await readWithAI(value, q, today, controller.signal)
        change = combinePreferences(change, result.change)
        origin = Object.keys(result.change).length ? result.provider : 'On device'
      } catch (error) {
        origin =
          error instanceof Error && error.message === 'AI paused'
            ? 'AI unavailable · Request limit · On device'
            : 'AI unavailable · On device'
      } finally {
        pending.current = null
        setBusy(false)
      }
      if (controller.signal.aborted) return
    }
    if (!Object.keys(change).length) {
      if (q === 'intro' && (start || localScope(value) === 'new')) {
        setTurns((old) => [
          ...old,
          { p, q: 'days', answer: value, origin, summary: 'Let’s plan a new Chicago trip.' },
        ])
        clearUI()
        return
      }
      if (q === 'intro') {
        // Keep the idea in this conversation. Don't write unparsed text to the trip.
        setTurns((history) => [
          ...history,
          {
            p,
            q: 'interests',
            answer: value,
            origin,
            summary: 'Let’s narrow it down so I can find places that fit your trip.',
          },
        ])
        clearUI()
        return
      }
      setNotice((origin ? origin + '. ' : '') + question(q, base))
      return
    }
    if (q === 'hotel' && p.days) delete change.days
    if ((change.theme || change.wishes) && guide === undefined) await loadGuide()
    update(value, change, origin, true)
  }
  function startEdit(topic: Topic) {
    setEdit(topic)
    setNotice('')
    setTags(topic === 'interests' ? (p.interests ?? []).filter((t) => t !== 'Open to ideas') : [])
    setDraft(
      topic === 'notes' ? (rows(p).find((r) => r[0] === 'notes' && r[2] !== 'None')?.[2] ?? '') : '',
    )
  }
  function reset() {
    try {
      if (autosave.current().updated || loaded.id === 'original')
        removeTrip(localStorage, autosave.current())
      load(blank())
    } catch {
      setNotice('Could not remove the saved copy. Check storage or reopen the page.')
      setConfirm(false)
    }
  }
  function launch() {
    if (!complete || busy) return
    if (
      plan &&
      Object.entries(plan.days).some(([n, d]) => +n > p.days! && d.stops.some((s) => s.locked))
    ) {
      setNotice('A later day contains a locked visit. Keep that day or unlock the visit first.')
      return
    }
    if (
      plan &&
      !shrink &&
      (plan.profile.days! > p.days! || (plan.profile.currency ?? 'USD') !== (p.currency ?? 'USD'))
    ) {
      setShrink(true)
      return
    }
    if (!plan || JSON.stringify(plan.profile) !== JSON.stringify(p)) {
      const next = createPlan(p, plan)
      setPlan(plan ? next : { ...next, title: loaded.title })
      setDay(Math.min(day, p.days!))
    }
    clearUI()
    map.overview()
    setShow(true)
  }
  function save() {
    if (autosave.flush()) setNotice('Saved on this device. Changes autosave here.')
  }
  useLayoutEffect(() => {
    if (library) autosave.flush()
  }, [library, autosave.flush])
  const shelf =
    library && open && location.hash.startsWith('#trip=') && guide === undefined ? (
      <section className="planner panel-bg" role="status">
        Opening shared trip…
      </section>
    ) : library && open ? (
      <TripLibrary
        key={location.hash}
        active={autosave.current()}
        problem={autosave.error}
        back={() => {
          setLibrary(false)
          if (show && plan) map.overview()
        }}
        minimize={() => {
          setLibrary(false)
          minimize()
        }}
        load={load}
      />
    ) : null
  if (show && plan)
    return (
      <>
        {shelf}
        <TripEditor
          explain={cloud && !!providers.length && plan !== loaded.plan}
          guideReady={guide}
          library={openLibrary}
          error={autosave.error}
          providers={providers}
          cloud={cloud}
          setCloud={setCloud}
          planRequest={(text, fresh, proposal) => {
            if (fresh) return newTrip(text, proposal)
            clearUI()
            map.locate()
            setShow(false)
            setBrief(true)
            setDraft(text)
            void submit(text, true, proposal)
            return true
          }}
          open={open && !library}
          plan={plan}
          day={day}
          changeDay={setDay}
          change={(next) => {
            setPlan(next)
            if (next.profile !== plan.profile)
              setTurns((old) => [...old.slice(0, -1), { ...old[old.length - 1], p: next.profile }])
            setNotice('')
          }}
          map={map}
          saved={saved}
          save={save}
          notice={notice}
          minimize={minimize}
          brief={() => {
            setShow(false)
            setBrief(true)
            setNotice('')
            map.locate()
          }}
        />
      </>
    )
  if (shelf) return shelf
  const suggestedDays =
    p.days ??
    Math.max(1, ...(p.wishes ?? []).map((w) => (typeof w.when === 'number' ? w.when : w.when ? 3 : 1)))
  const here = question(q, base)
  const tagList = [...new Set([...interests, ...(p.theme ? [p.theme] : []), ...tags])]
  const mode = cloud && providers.length && q !== 'notes' ? 'Cloud AI' : 'On device'
  return (
    <section
      aria-label="Chicago trip planner"
      hidden={!open}
      className="planner panel-bg"
      data-question={q}
    >
      <SheetGrip />
      <div className="chat-head">
        <div className="guide-star">
          <Sparkles size={20} />
        </div>
        <div className="chat-name">
          <b>Trip planner</b>
          <span>
            {mode} <i />{' '}
            {autosave.error ? 'Unsaved' : saved ? 'Autosaved' : autosave.dirty ? 'Saving…' : 'Chicago'}
          </span>
        </div>
        <button
          className="lib-trigger"
          aria-label="My trips"
          title="My trips"
          disabled={busy}
          onClick={openLibrary}
        >
          <FolderOpen size={17} />
          <span>My trips</span>
        </button>
        {turns.length > 1 && !edit && (
          <button
            className="icon"
            disabled={busy}
            title="Undo answer"
            aria-label="Undo answer"
            onClick={() => {
              if (!plan && !Object.keys(turns.at(-2)!.p).length) {
                reset()
                return
              }
              setTurns(turns.slice(0, -1))
              clearUI()
            }}
          >
            <Undo2 size={17} />
          </button>
        )}
        {active && !review && !edit && Object.keys(p).length > 0 && (
          <button
            className="icon"
            disabled={busy}
            aria-label="Review trip"
            title="Review trip"
            onClick={() => {
              setBrief(true)
              setNotice('')
            }}
          >
            <ListChecks size={19} />
          </button>
        )}
        {active && (
          <button
            className="icon"
            disabled={busy}
            aria-label="Start over"
            title="Start over"
            onClick={() => setConfirm(!confirm)}
          >
            <RotateCcw size={16} />
          </button>
        )}
        <button
          className="icon"
          aria-label="Minimize planner"
          title="Minimize planner"
          onClick={() => {
            minimize()
            requestAnimationFrame(() => {
              ;(document.querySelector<HTMLElement>('.start-trip') ?? resume.current)?.focus({
                preventScroll: true,
              })
            })
          }}
        >
          <Minus size={20} />
        </button>
      </div>
      {confirm ? (
        <div className="chat-confirm">
          <b>Clear this trip{saved || autosave.current().updated ? ' and its saved copy' : ''}?</b>
          <div className="options">
            <button onClick={() => setConfirm(false)}>Keep planning</button>
            <button onClick={reset}>Clear trip</button>
          </div>
        </div>
      ) : (
        <>
          <div className="chat-thread" ref={chat} tabIndex={0} aria-label="Conversation">
            {review ? (
              <div className="brief">
                <small>{complete ? 'Your trip brief' : 'Trip so far'}</small>
                <h2>Chicago{p.days ? ' · ' + p.days + (p.days === 1 ? ' day' : ' days') : ''}</h2>
                <p>
                  {complete
                    ? 'Tap a detail to edit it or tell me what to change.'
                    : 'Here’s what we’ve covered. You can edit any detail.'}
                </p>
                {complete && (
                  <div className="build-trip">
                    {shrink && (
                      <p role="alert">
                        A shorter trip drops stops and nights beyond checkout. Changing currency clears
                        entered prices. These changes will autosave.
                      </p>
                    )}
                    <button className="primary" disabled={busy || guide === undefined} onClick={launch}>
                      <Sparkles size={16} />
                      {shrink
                        ? 'Apply changes'
                        : plan
                          ? JSON.stringify(plan.profile) === JSON.stringify(p)
                            ? 'Back to itinerary'
                            : 'Update itinerary'
                          : 'Build my itinerary'}
                    </button>
                    {shrink && (
                      <button className="stop-edit" onClick={() => setShrink(false)}>
                        Cancel
                      </button>
                    )}
                    {plan && JSON.stringify(plan.profile) !== JSON.stringify(p) && (
                      <p>
                        {newActivities(p, plan.profile)
                          ? 'I’ll keep days with edited stops and suggest places for open days.'
                          : 'I’ll keep days you edited and refresh the other suggestions.'}
                      </p>
                    )}
                  </div>
                )}
                {last.p.wishes && last.summary && <p>{last.summary}</p>}
                {last.origin && <span className="msg-origin">{last.origin}</span>}
                {rows(p).map(([topic, label, text]) => (
                  <button
                    className="review-row"
                    key={topic}
                    onClick={() => startEdit(topic)}
                    aria-label={'Edit ' + label}
                    disabled={busy}
                  >
                    <span>{label}</span>
                    <b>{text}</b>
                    <Pencil size={13} />
                  </button>
                ))}
                {complete && (
                  <TimeOptions
                    value={p.timing ?? timingFor(p.pace)}
                    travel={p.travel}
                    save={(timing, _, travel) =>
                      update('Daily schedule', { timing, ...(travel ? { travel } : {}) })
                    }
                  />
                )}
                <div className="options actions">
                  {!complete && (
                    <button className="solid" disabled={busy} onClick={() => setBrief(false)}>
                      Keep planning
                    </button>
                  )}
                  {!plan && (
                    <button
                      className={complete ? '' : 'solid'}
                      onClick={save}
                      disabled={busy}
                      aria-label="Save on device"
                    >
                      {saved ? <Check size={15} /> : <Bookmark size={15} />}
                      {saved ? 'Saved on device' : 'Save on device'}
                    </button>
                  )}
                  {complete && (
                    <>
                      <button onClick={() => browse('Explore')}>
                        <Map size={14} />
                        River walk
                      </button>
                      {p.days !== 1 && (
                        <button onClick={() => browse('Hotels')}>
                          <BedDouble size={15} />
                          Hotels
                        </button>
                      )}
                    </>
                  )}
                </div>
                {saved && <p>Open My trips to manage your saved plans.</p>}
              </div>
            ) : (
              <>
                {!edit &&
                  turns.slice(0, -1).map((turn, i) => {
                    const next = turns[i + 1]
                    return (
                      <div className="exchange" key={i}>
                        {turn.summary && <div className="readback">{turn.summary}</div>}
                        <div className="asked">{question(turn.q, turn.p)}</div>
                        <div className="user-msg">{next.answer}</div>
                        {next.origin && <div className="msg-origin">{next.origin}</div>}
                      </div>
                    )
                  })}
                {edit && (
                  <button
                    className="stop-edit"
                    disabled={busy}
                    onClick={() => {
                      setEdit(undefined)
                      setDraft('')
                      setNotice('')
                      setTags([])
                    }}
                  >
                    <X size={14} /> Cancel edit
                  </button>
                )}
                <div className="current-question" key={turns.length + q} aria-live="polite">
                  {start && turns.length <= 2 && !edit && (
                    <div className="msg-origin">New trip · Previous trip saved in My trips</div>
                  )}
                  {!edit && last.summary && <div className="readback">{last.summary}</div>}
                  {q === 'intro' ? (
                    <>
                      <h2>{here}</h2>
                      <p>
                        Start with the kind of trip you want. I’ll ask about dates, budget and the other
                        details as we go.
                      </p>
                      {!busy && !start && (
                        <TravelDefaults apply={(prefs) => update('Use saved preferences', prefs)} />
                      )}
                    </>
                  ) : (
                    <div className="asked">{here}</div>
                  )}
                </div>
                <div className="options">
                  {p.interests?.length &&
                    (q === 'days' || q === 'start' || q === 'budget' || q === 'travelers') &&
                    !edit &&
                    !plan && (
                      <button
                        className="solid"
                        disabled={busy || guide === undefined}
                        onClick={() => {
                          const profile = mergeTrip(
                            {
                              travelers: 1,
                              days: suggestedDays,
                              start: 'Flexible',
                              budget: 'Flexible',
                              pace: 'Balanced',
                              walking: 'Flexible',
                              transport: 'Flexible',
                              notes: 'None',
                              hotel: 'Flexible',
                            },
                            p,
                          )
                          const next = nextTopic(profile)
                          if (next !== 'review') return update('Use a flexible schedule', profile)
                          setTurns((h) => [
                            ...h,
                            { p: profile, q: next, answer: 'Use a flexible schedule' },
                          ])
                          setPlan({ ...createPlan(profile), title: loaded.title })
                          map.overview()
                          setShow(true)
                        }}
                      >
                        {p.days
                          ? 'Draft my itinerary'
                          : suggestedDays === 1
                            ? 'Draft a flexible day'
                            : 'Draft ' + suggestedDays + ' days'}
                        {!p.travelers ? ' for one' : ''}
                      </button>
                    )}
                  {q === 'start' && (
                    <label className="date-chip">
                      <CalendarDays size={15} />
                      Pick arrival
                      <input
                        type="date"
                        disabled={busy}
                        min={chicagoDate()}
                        aria-label="Arrival date"
                        onChange={(e) => {
                          const start = e.target.value
                          if (e.target.validity.valid && start) update(when({ ...p, start }), { start })
                        }}
                      />
                    </label>
                  )}
                  {q === 'interests' &&
                    tagList.map((label) => (
                      <button
                        key={label}
                        disabled={busy}
                        aria-pressed={tags.includes(label)}
                        onClick={() =>
                          setTags(
                            tags.includes(label)
                              ? tags.filter((tag) => tag !== label)
                              : [...tags, label],
                          )
                        }
                      >
                        {label}
                      </button>
                    ))}
                  {choices(q, base).map(([label, change]) => (
                    <button key={label} disabled={busy} onClick={() => update(label, change)}>
                      {label}
                    </button>
                  ))}
                </div>
                {q === 'interests' && (
                  <div className="options pick-tags">
                    <button
                      className="solid"
                      disabled={busy}
                      onClick={() =>
                        update(tags.length ? tags.join(' · ') : 'Open to ideas', {
                          interests: tags.length ? tags : ['Open to ideas'],
                        })
                      }
                    >
                      {tags.length ? 'Continue (' + tags.length + ')' : 'Open to ideas'}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
          <div className="chat-bottom">
            {providers.length > 0 && q !== 'notes' && (
              <div className="cloud-setting">
                <button aria-pressed={cloud} disabled={busy} onClick={() => setCloud(!cloud)}>
                  <Cloud size={14} />
                  {cloud ? 'AI on' : 'Use AI'}
                </button>
                <span>
                  {cloud
                    ? 'Replies, interests and public stops go to '
                    : 'Plan and explain public stops with '}
                  {providers.join(' or ')}.
                </span>
              </div>
            )}
            {q === 'intro' && hasBackend && !providers.length && (
              <div className="chat-status">Cloud AI is unavailable. You can plan locally.</div>
            )}
            {(notice || autosave.error) && (
              <div className="chat-status" role="status">
                {autosave.error || notice}
              </div>
            )}
            {busy ? (
              <div className="waiting" role="status">
                Reading your message… <button onClick={() => pending.current?.abort()}>Cancel</button>
              </div>
            ) : (
              <form
                className="composer"
                onSubmit={(e) => {
                  e.preventDefault()
                  void submit()
                }}
              >
                <textarea
                  ref={field}
                  rows={1}
                  aria-label="Message trip planner"
                  placeholder={
                    q === 'days'
                      ? 'Any length, e.g. 45 days'
                      : q === 'intro'
                        ? 'A relaxed trip for photos and jazz…'
                        : review
                          ? 'What would you change?'
                          : q === 'budget'
                            ? 'Group total, e.g. $800 USD'
                            : 'Type a reply…'
                  }
                  maxLength={wordLimit}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault()
                      void submit()
                    }
                  }}
                />
                <button aria-label="Send message" disabled={!draft.trim()}>
                  <ArrowUp size={19} />
                </button>
              </form>
            )}
          </div>
        </>
      )}
    </section>
  )
}
