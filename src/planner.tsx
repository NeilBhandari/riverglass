import { useEffect, useLayoutEffect, useRef, useState } from 'react'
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
} from 'lucide-react'
import { chicagoDate } from '../shared/stay.ts'
import { interests, validTrip, wordLimit, type Trip, type Topic } from '../shared/profile.ts'
import { interpret, mergeTrip, nextTopic } from './preferences.ts'
import { choices, question, recap, rows, when } from './questions.ts'
import { configured, hasBackend, privateReply, readWithAI } from './plannerAI.ts'
import './planner.css'
import { TripEditor, type MapControls } from './TripEditor.tsx'
import { createPlan, validPlan, type Plan } from './itinerary.ts'

const storageKey = 'riverglass.chicago.brief.v1'
type Turn = { p: Trip; q: Topic; answer?: string; summary?: string; origin?: string }
function initial(): { turns: Turn[]; plan?: Plan; day?: number } {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (raw?.version === 2 && validPlan(raw.plan)) {
      const plan: Plan = raw.plan
      const day =
        Number.isSafeInteger(raw.day) && raw.day >= 1 && raw.day <= plan.profile.days! ? raw.day : 1
      return {
        plan,
        day,
        turns: [{ p: plan.profile, q: 'review', summary: 'I’ve opened your saved trip.' }],
      }
    }
    const p: unknown = raw
    if (validTrip(p) && Object.keys(p).length) {
      if (p.start && p.start !== 'Flexible' && p.start < chicagoDate()) delete p.start
      return { turns: [{ p, q: nextTopic(p), summary: 'Welcome back. I’ve opened your saved brief.' }] }
    }
  } catch {
    /* Browser storage may be disabled. */
  }
  return { turns: [{ p: {}, q: 'intro' }] }
}
type Props = {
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
export function Planner({ open, minimize, onProgress, browse, map }: Props) {
  const [loaded] = useState(initial)
  const [turns, setTurns] = useState(loaded.turns)
  const [plan, setPlan] = useState(loaded.plan)
  const [show, setShow] = useState(!!loaded.plan)
  const [day, setDay] = useState(loaded.day ?? 1)
  const [storedPlan, setStoredPlan] = useState(loaded.plan)
  const [shrink, setShrink] = useState(false)
  const [saved, setSaved] = useState(!!turns[0].summary)
  const [edit, setEdit] = useState<Topic>()
  const [brief, setBrief] = useState(false)
  const [draft, setDraft] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [notice, setNotice] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [providers, setProviders] = useState<string[]>([])
  const [cloud, setCloud] = useState(false)
  const [busy, setBusy] = useState(false)
  const [stored, setStored] = useState(saved ? JSON.stringify(turns[0].p) : '')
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
  const dirty = JSON.stringify(p) !== stored
  const active = turns.length > 1 || !!turns[0].summary
  useEffect(() => {
    onProgress(complete ? 'My trip' : active ? 'Resume trip' : 'Plan my trip')
  }, [active, complete, onProgress])
  useEffect(() => {
    if (!open) return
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
  }, [open, show])
  useEffect(() => () => pending.current?.abort(), [])
  useLayoutEffect(() => {
    const box = chat.current
    if (!box || !open) return
    box.scrollTop = review || q === 'intro' || q === 'interests' ? 0 : box.scrollHeight
    if (q === 'interests') {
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
    const next = nextTopic(updated)
    if (typed && JSON.stringify(updated) === JSON.stringify(p) && next === q) {
      setNotice('I already have that detail. Try a different answer or use the choices.')
      return
    }
    const summary = typed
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
  async function submit() {
    const value = draft.trim()
    if (!value || busy) return
    if (/[<>]/.test(value)) {
      setNotice('Please use plain text without angle brackets.')
      return
    }
    setNotice('')
    const today = chicagoDate()
    const local = interpret(value, q, base, today)
    if (local.warning) {
      setNotice(local.warning)
      return
    }
    let change = local.change
    let origin = ''
    if (cloud && providers.length && privateReply(value, q)) origin = 'Kept on device'
    else if (
      cloud &&
      providers.length &&
      /[a-zA-Z]{2,}/.test(value) &&
      (value.split(/\s+/).length >= 3 || !Object.keys(change).length)
    ) {
      const controller = new AbortController()
      pending.current = controller
      setBusy(true)
      try {
        const result = await readWithAI(value, q, today, controller.signal)
        // Keep unambiguous local numbers and dates, supplement nuanced language with the model.
        change = {
          ...result.change,
          ...change,
          ...(result.change.interests ? { interests: result.change.interests } : {}),
        }
        origin = result.provider
      } catch {
        origin = 'AI unavailable · On device'
      } finally {
        pending.current = null
        setBusy(false)
      }
      if (controller.signal.aborted) return
    }
    if (!Object.keys(change).length) {
      setNotice(
        (origin ? origin + '. ' : '') +
          'I’m not sure I understood. Try a shorter answer or choose an option.',
      )
      return
    }
    if (q === 'hotel' && p.days) delete change.days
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
      localStorage.removeItem(storageKey)
    } catch {
      if (saved) {
        setNotice('Your browser blocked removal of the saved brief.')
        setConfirm(false)
        return
      }
    }
    setPlan(undefined)
    setStoredPlan(undefined)
    setDay(1)
    setSaved(false)
    setStored('')
    setCloud(false)
    setTurns([{ q: 'intro', p: {} }])
    clearUI()
  }
  function launch() {
    if (!complete || busy) return
    if (
      plan &&
      !shrink &&
      (plan.profile.days! > p.days! || (plan.profile.currency ?? 'USD') !== (p.currency ?? 'USD'))
    ) {
      setShrink(true)
      return
    }
    if (!plan || JSON.stringify(plan.profile) !== JSON.stringify(p)) {
      setPlan(createPlan(p, plan))
      setDay(Math.min(day, p.days!))
    }
    clearUI()
    map.overview()
    setShow(true)
  }
  function savePlan() {
    try {
      if (!plan || !validPlan(plan)) throw Error()
      localStorage.setItem(storageKey, JSON.stringify({ version: 2, plan, day }))
      setStoredPlan(plan)
      setStored(JSON.stringify(plan.profile))
      setSaved(true)
      setNotice('Saved on this device. Save again after changes.')
    } catch {
      setNotice('I couldn’t save this trip. Keep this window open to keep your edits.')
    }
  }
  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(p))
      setSaved(true)
      setStored(JSON.stringify(p))
      setNotice('Trip details saved in this browser. Your chat stays in memory.')
    } catch {
      setNotice('This browser blocked saving. Your answers will last until you reload.')
    }
  }
  if (show && plan)
    return (
      <TripEditor
        providers={providers}
        open={open}
        plan={plan}
        day={day}
        changeDay={setDay}
        change={(next) => {
          setPlan(next)
          setNotice('')
        }}
        map={map}
        saved={plan === storedPlan}
        save={savePlan}
        notice={notice}
        minimize={minimize}
        brief={() => {
          setShow(false)
          setBrief(true)
          setNotice('')
          map.locate()
        }}
      />
    )
  const here = question(q, base)
  const tagList = [...new Set([...interests, ...tags])]
  const mode = cloud && providers.length && q !== 'notes' ? 'Cloud AI' : 'On device'
  return (
    <section
      aria-label="Chicago trip planner"
      hidden={!open}
      className="planner panel-bg"
      data-question={q}
    >
      <div className="chat-head">
        <div className="guide-star">
          <Sparkles size={20} />
        </div>
        <div className="chat-name">
          <b>Trip planner</b>
          <span>
            {mode} <i /> Chicago
          </span>
        </div>
        {turns.length > 1 && !edit && (
          <button
            className="icon"
            disabled={busy}
            title="Undo answer"
            aria-label="Undo answer"
            onClick={() => {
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
          <b>Clear this trip{saved ? ' and its saved copy' : ''}?</b>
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
                        entered prices. Your saved copy stays as it is until you save again.
                      </p>
                    )}
                    <button className="primary" disabled={busy} onClick={launch}>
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
                      <p>I’ll keep days you edited and refresh the other suggestions.</p>
                    )}
                  </div>
                )}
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
                      disabled={busy || (saved && !dirty)}
                    >
                      {saved && !dirty ? <Check size={15} /> : <Bookmark size={15} />}
                      {saved ? (dirty ? 'Update saved trip' : 'Saved on device') : 'Save on device'}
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
                {saved && <p>Start over to remove the saved copy.</p>}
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
                  {!edit && last.summary && <div className="readback">{last.summary}</div>}
                  {q === 'intro' ? (
                    <>
                      <h2>{here}</h2>
                      <p>
                        Tell me who’s coming, your budget or what you’d love to see. I’ll ask about the
                        rest.
                      </p>
                    </>
                  ) : (
                    <div className="asked">{here}</div>
                  )}
                </div>
                <div className="options">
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
                  {cloud ? 'Sends detailed replies to ' : 'Process detailed replies with '}
                  {providers.join(' or ')}.
                </span>
              </div>
            )}
            {q === 'intro' && hasBackend && !providers.length && (
              <div className="chat-status">Cloud AI is unavailable. You can plan locally.</div>
            )}
            {notice && (
              <div className="chat-status" role="status">
                {notice}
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
                        ? 'A few days of jazz and great food…'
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
