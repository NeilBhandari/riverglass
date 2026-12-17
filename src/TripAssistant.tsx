import { useWalking } from './walkClient.ts'
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import {
  TriangleAlert,
  ArrowDown,
  ArrowUpLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Minus,
  Pencil,
  Sparkles,
} from 'lucide-react'
import { type Intent, validEditRequest } from '../shared/edits.ts'
import { loadGuide, preferences } from './guide.ts'
import { localScope, type Proposal } from './conversation.ts'
import { chicagoDate } from '../shared/stay.ts'
import { readEdit, readWithAI } from './plannerAI.ts'
import type { Plan } from './itinerary.ts'
import { localIntent, multipleEdits, priceRequest } from './editLanguage.ts'
import { mealIn, resolveEdit, type Choices, type Decision, type Preview } from './edits.ts'
import './edits.css'

export type EditSession = { source: Plan; day: number; cloud: boolean; text: string; selected?: string }
type Props = {
  session: EditSession
  onClose: () => void
  onDraft: (s: string) => void
  onExplain: () => void
  onPlan: (fresh: boolean, proposal?: Proposal) => void
  onApply: (p: Preview) => void
  onMinimize: () => void
}
type Answer = {
  searches?: string[]
  explain?: boolean
  proposal?: Proposal
  intent?: Intent
  origin: string
  error?: string
}
async function interpret(session: EditSession, signal: AbortSignal): Promise<Answer> {
  const { text, cloud } = session
  const local = 'On device'
  let origin = local
  const parsed = localIntent(text)
  if (!parsed || ['replace', 'add', 'stay'].includes(parsed.action)) await loadGuide()
  if (signal.aborted) return { origin: local }
  const criteria = preferences(parsed?.value ?? '')
  if (cloud && validEditRequest({ edit: true, text })) {
    try {
      // For an explicit new trip, use the same extraction as the initial
      // questionnaire. No competing single-stop instructions or second call.
      if (localScope(text) === 'new') {
        const { change, provider } = await readWithAI(text, 'intro', chicagoDate(), signal)
        return { origin: provider, proposal: { scope: 'new', change, provider } }
      }
      const reply = await readEdit(text, signal)
      // Some providers classify a request for a single meal as a new trip
      // preference. Its day and time still belong to this one stop.
      if (parsed && (parsed.action === 'add' || parsed.action === 'replace') && mealIn(parsed.value)) {
        if ('scope' in reply) {
          const { change } = reply
          return {
            origin: reply.provider,
            intent: parsed,
            searches: change.searches ?? change.wishes?.[0]?.searches,
          }
        }
        if ('intent' in reply && reply.intent.action === parsed.action)
          return { origin: reply.provider, intent: parsed, searches: reply.searches }
      }
      if ('explain' in reply) return { origin: reply.provider, explain: true }
      if ('scope' in reply) {
        return { origin: reply.provider, proposal: reply }
      }
      const { intent, provider, searches } = reply
      // An explicit day, time or action understood locally cannot disappear in transit.
      if (
        intent.action !== 'clarify' &&
        (!parsed ||
          (intent.action === parsed.action &&
            (!parsed.day || intent.day) &&
            (!parsed.to || intent.to) &&
            (!parsed.time || intent.time) &&
            (!parsed.target || intent.target)))
      ) {
        return {
          searches,
          intent: parsed
            ? {
                ...intent,
                day: parsed.day,
                to: parsed.to,
                time: parsed.time,
                value:
                  ['price', 'duration'].includes(parsed.action) ||
                  !parsed.value.toLowerCase().includes(intent.value.toLowerCase()) ||
                  criteria.food ||
                  criteria.area ||
                  criteria.themes.length
                    ? parsed.value
                    : intent.value,
              }
            : intent.action === 'add' && mealIn(text) && !mealIn(intent.value)
              ? { ...intent, value: intent.value + ' for ' + mealIn(text) }
              : intent,
          origin: provider,
        }
      }
      origin = 'On device · AI unsure'
    } catch (error) {
      origin =
        error instanceof Error && error.message === 'AI paused'
          ? 'On device · AI unavailable · Request limit'
          : 'On device · AI unavailable'
    }
  } else if (cloud) origin = 'Kept on device'
  const scope = localScope(text)
  if (scope) return { origin, proposal: { scope, provider: origin, change: {} } }
  if (multipleEdits(text) || /\b(?:don't|do not|never|except)\b/i.test(text))
    return {
      origin: local,
      error: 'Let’s do one change at a time. Which stop would you like to edit first?',
    }
  if (priceRequest(text))
    return {
      origin: local,
      error:
        'I don’t have verified prices to compare. You can enter an estimate like “Set stop 2 to $12 per person”.',
    }
  return { origin, intent: parsed }
}
function decide(session: EditSession, answer: Answer, choices: Choices): Decision {
  const { intent, error } = answer
  if (!intent)
    return {
      kind: 'question',
      options: [],
      message: error ?? 'Should I use this to start a new trip or update your current trip?',
    }
  const { source, day, selected } = session
  const pick = { ...choices }
  if (
    selected &&
    pick.index === undefined &&
    !intent.day &&
    /^(?:it|that|this|this stop|that stop|the selected stop)$/i.test(intent.target)
  ) {
    const hits = source.days[day]?.stops.flatMap((a, i) => (a.id === selected ? [i] : [])) ?? []
    if (hits.length === 1) pick.index = hits[0]
  }
  return resolveEdit(source, day, intent, pick, answer.searches)
}

export function TripAssistant({
  session,
  onPlan,
  onExplain,
  onClose,
  onDraft,
  onApply,
  onMinimize,
}: Props) {
  const { source, day, text } = session
  const [result, setResult] = useState<Answer>()
  const [picks, setPicks] = useState<Choices[]>([{}])
  const scroll = useRef<HTMLDivElement>(null)
  const explain = useEffectEvent(onExplain)
  const propose = useEffectEvent((p: Proposal) => onPlan(p.scope === 'new', p))
  useEffect(() => {
    if (!text) return
    const controller = new AbortController()
    interpret(session, controller.signal).then((answer) => {
      if (controller.signal.aborted) return
      if (answer.explain) explain()
      else if (answer.proposal) propose(answer.proposal)
      else setResult(answer)
    })
    return () => controller.abort()
  }, [session, text])
  useLayoutEffect(() => {
    if (scroll.current) {
      scroll.current.scrollTop = 0
      scroll.current.focus({ preventScroll: true })
    }
  }, [result, picks])
  const review = useWalking(
    useCallback(() => result && decide(session, result, picks.at(-1)!), [session, result, picks]),
  )
  const decision = review.loading || review.failed ? undefined : review.value
  const count = source.days[day]?.stops.length ?? 0
  const examples = [
    ...(count
      ? ['Move stop 1 to 10:30 am', 'Replace the last stop with a café', 'Make stop 1 45 minutes']
      : []),
    ...(count > 1
      ? ['Swap stops 1 and 2', 'Make day ' + day + ' less busy', 'Reduce walking on day ' + day]
      : []),
    'Plan me a new trip',
    'Make this trip 3 days',
    'Add a café on day ' + day + ' at 3 pm',
    ...(source.profile.days! > 1 ? ['Stay at The Langham for night 1'] : []),
  ]
  return (
    <>
      <div className="trip-top assistant-head">
        <button className="icon" aria-label="Back to trip" onClick={onClose}>
          <ChevronLeft size={20} />
        </button>
        <strong>
          <Sparkles size={16} />
          Trip assistant
        </strong>
        <button className="icon" aria-label="Minimize planner" onClick={onMinimize}>
          <Minus size={18} />
        </button>
      </div>
      <div className="trip-scroll assistant-body" ref={scroll} tabIndex={-1} aria-live="polite">
        {!text ? (
          <>
            <h2>What would you like to plan?</h2>
            <p>
              Start a separate trip, adjust your plans or edit a stop. I’ll keep your current trip saved.
            </p>
            <div className="edit-options">
              {examples.map((s) => (
                <button key={s} onClick={() => onDraft(s)}>
                  {s}
                  <ArrowUpLeft size={16} />
                </button>
              ))}
            </div>
            <p className="trip-small">
              I use the day you’re viewing unless you name another.{' '}
              {session.cloud
                ? 'I send your request to AI. Explanations also use interests and public stops.'
                : 'These examples work on this device.'}
            </p>
          </>
        ) : (
          <>
            <button className="edit-prompt" aria-label="Revise my message" onClick={() => onDraft(text)}>
              {text}
              <Pencil size={13} />
            </button>
            <div className="edit-by">
              <Sparkles size={15} />
              {result?.origin ?? 'Checking your request…'}
            </div>
            {review.loading && <p role="status">Checking travel times for this change…</p>}
            {!review.loading && review.failed && (
              <p role="status">
                I couldn’t load the route data.{' '}
                <button className="route-open" onClick={review.retry}>
                  Retry routes
                </button>
              </p>
            )}
            {decision?.kind === 'question' && (
              <>
                <h2>{decision.message}</h2>
                <div className="edit-options">
                  {!result?.intent && !result?.error && (
                    <>
                      <button onClick={() => onPlan(true)}>
                        Start a new trip
                        <ChevronRight size={16} />
                      </button>
                      <button onClick={() => onPlan(false)}>
                        Update this trip
                        <ChevronRight size={16} />
                      </button>
                    </>
                  )}
                  {decision.options.map(({ label, detail, pick }, i) => (
                    <button
                      key={i}
                      onClick={() => setPicks((list) => [...list, { ...list.at(-1), ...pick }])}
                    >
                      <span>
                        {label}
                        {detail && <em>{detail}</em>}
                      </span>
                      <ChevronRight size={16} />
                    </button>
                  ))}
                </div>
              </>
            )}
            {decision?.kind === 'preview' && (
              <>
                <h2>{decision.title}</h2>
                <div className="edit-scope">{decision.scope}</div>
                <div className="edit-diff">
                  <div>
                    <em>Now</em>
                    {decision.before}
                  </div>
                  <ArrowDown size={16} />
                  <div>
                    <em>Proposed</em>
                    {decision.after}
                  </div>
                </div>
                {decision.warnings.map((s, i) => (
                  <p className="edit-warning" key={i}>
                    <TriangleAlert size={16} />
                    {s}
                  </p>
                ))}
                {decision.notes.map((note, i) => (
                  <p key={i}>{note}</p>
                ))}
                <p className="trip-small">
                  {decision.hotel
                    ? 'Other nights stay as planned.'
                    : 'Everything else stays in your trip.'}{' '}
                  You can undo this change.
                </p>
              </>
            )}
            {picks.length > 1 && (
              <button className="text-action" onClick={() => setPicks((t) => t.slice(0, -1))}>
                Choose again
              </button>
            )}
          </>
        )}
      </div>
      <div className="edit-actions">
        <button onClick={onClose}>Cancel</button>
        {decision?.kind === 'preview' && decision.warnings.length > 0 && (
          <button
            className="edit-caution"
            aria-label="Show warnings"
            onClick={() =>
              scroll.current?.querySelector('.edit-warning')?.scrollIntoView({ block: 'center' })
            }
          >
            <TriangleAlert size={17} />
            {decision.warnings.length}
          </button>
        )}
        {decision?.kind === 'preview' ? (
          <button className="primary" onClick={() => onApply(decision)}>
            <Check size={17} />
            Apply change
          </button>
        ) : decision || !text ? (
          <button className="primary" onClick={() => onDraft(text)}>
            {text ? 'Edit request' : 'Write a request'}
          </button>
        ) : null}
      </div>
    </>
  )
}
