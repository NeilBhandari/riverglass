import { useWalking } from './walkClient.ts'
import { readCoordination, type RequestPlan } from './coordinate.ts'
import type { RequestView } from './OptimizeTrip.tsx'
import { readAdjustment, type Adjustment } from './replan.ts'
import { previewRouting, routingEdit, type Routing } from './routePreferences.ts'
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
import { requestedTags } from './venueInfo.ts'
import { readTravel } from './travel.ts'
import { splitEdits, editLimit, type Intent, validEditRequest } from '../shared/edits.ts'
import { loadGuide, preferences } from './guide.ts'
import { localScope, type Proposal } from './conversation.ts'
import { chicagoDate } from '../shared/stay.ts'
import { readEdit, readWithAI } from './plannerAI.ts'
import {
  follows,
  adjustedPreview,
  readOperations,
  runEdits,
  type Operation,
  type Answers,
  type Turn,
} from './requests.ts'
import { localIntent, multipleEdits, priceRequest } from './editLanguage.ts'
import { mealIn, type Decision, type Preview } from './edits.ts'
import './edits.css'

export type EditSession = Turn & { cloud: boolean; text: string }
type Props = {
  session: EditSession
  onClose: () => void
  onDraft: (s: string) => void
  onExplain: () => void
  onAdjust: (change: Adjustment) => void
  onOptimize: (v: Omit<RequestView, 'done'>) => void
  onPlan: (fresh: boolean, proposal?: Proposal) => void
  onApply: (p: Preview) => void
  onPreview: (p?: Preview) => void
  onMinimize: () => void
}
type Answer = {
  coordinated?: RequestPlan
  adjustment?: Adjustment
  routing?: Routing
  operations?: Operation[]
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
  const scope = localScope(text)
  const routing = scope !== 'new' && routingEdit(text)
  if (scope === 'brief' && Object.keys(readTravel(text)).length)
    return { origin: local, proposal: { scope, provider: local, change: {} } }
  const pieces = splitEdits(text)
  const multiple = pieces.length > 1 && scope !== 'new'
  const coordinated = scope !== 'new' ? readCoordination(text, session.source, session.day) : undefined
  if (coordinated && (!cloud || coordinated.kind === 'balance')) return { origin, coordinated }
  const adjustment =
    !multiple && scope !== 'new' ? readAdjustment(text, session.source, session.day) : undefined
  if (adjustment && !cloud) return { origin, adjustment }
  const missing =
    'I couldn’t resolve every change. Nothing has been applied. Include a stop and a day for each change.'
  if (multiple && pieces.length > editLimit)
    return { origin, error: 'Try up to ' + editLimit + ' changes at a time.' }
  if (!routing && (multiple || !parsed || ['replace', 'add', 'stay'].includes(parsed.action)))
    await loadGuide()
  if (signal.aborted) return { origin: local }
  const criteria = preferences(parsed?.value ?? '')
  if (cloud && !(routing && routing.access) && validEditRequest({ edit: true, text })) {
    try {
      // For an explicit new trip, use the same extraction as the initial
      // questionnaire. No competing single-stop instructions or second call.
      if (scope === 'new') {
        const { change, provider } = await readWithAI(text, 'intro', chicagoDate(), signal)
        return { origin: provider, proposal: { scope: 'new', change, provider } }
      }
      const reply = await readEdit(text, signal)
      const joint = readCoordination(
        text,
        session.source,
        session.day,
        'changes' in reply ? reply.changes : 'intent' in reply ? reply.intent : undefined,
      )
      if (
        coordinated?.kind === 'detour' &&
        (joint?.kind !== 'detour' || (!coordinated.error && joint.error))
      )
        return { origin: local, coordinated }
      if (joint || coordinated)
        return {
          origin: joint ? reply.provider + ' + on device' : local,
          coordinated: joint ?? coordinated,
        }
      if (!multiple) {
        const recognized =
          'intent' in reply && reply.intent.action === 'replan'
            ? readAdjustment(text, session.source, session.day, reply.intent)
            : undefined
        if (recognized || adjustment)
          return {
            origin: recognized ? reply.provider + ' + on device' : local,
            adjustment: recognized ?? adjustment,
          }
      }
      if ('scope' in reply && reply.scope === 'brief') {
        const routeOnly = Object.keys(reply.change).every((k) =>
          ['routeBy', 'maxWalk', 'noDrive', 'transport', 'walking'].includes(k),
        )
        const preferences = routeOnly && routingEdit(text, reply.change)
        if (preferences) return { origin: reply.provider, routing: preferences }
      } else if (routing) return { origin: reply.provider + ' + on device', routing }
      if ('changes' in reply || multiple) {
        const fromModel = 'changes' in reply ? readOperations(text, reply.changes) : undefined
        const operations = fromModel ?? readOperations(text)
        return {
          origin: fromModel ? reply.provider + ' + on device' : local,
          operations,
          error: operations ? undefined : missing,
        }
      }
      if (parsed && follows(parsed) && scope === undefined) {
        return {
          intent: parsed,
          origin: reply.provider + ' + on device',
          searches: 'intent' in reply ? reply.searches : undefined,
        }
      }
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
                  requestedTags(parsed.value).length ||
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
  if (coordinated) return { origin, coordinated }
  if (adjustment) return { origin, adjustment }
  if (routing) return { origin, routing }
  if (multiple) {
    const operations = readOperations(text)
    return { origin, operations, error: operations ? undefined : missing }
  }
  if (scope) return { origin, proposal: { scope, provider: origin, change: {} } }
  if (multipleEdits(text) || /\b(?:don't|do not|never|except)\b/i.test(text))
    return {
      origin: local,
      error: missing,
    }
  if (priceRequest(text))
    return {
      origin: local,
      error:
        'I don’t have verified prices to compare. You can enter an estimate like “Set stop 2 to $12 per person”.',
    }
  return { origin, intent: parsed }
}
function decide(session: EditSession, answer: Answer, choices: Answers): Decision {
  if (answer.routing)
    return previewRouting(session.pending?.plan ?? session.source, session.day, answer.routing)
  if (answer.operations) return runEdits(session, answer.operations, choices)
  if (answer.intent)
    return runEdits(session, [{ intent: answer.intent, searches: answer.searches }], choices)
  return {
    kind: 'question',
    options: [],
    message: answer.error ?? 'Should I use this to start a new trip or update your current trip?',
  }
}

export function TripAssistant({
  session,
  onPlan,
  onExplain,
  onAdjust,
  onOptimize,
  onClose,
  onDraft,
  onApply,
  onPreview,
  onMinimize,
}: Props) {
  const { source, day, text } = session
  const [result, setResult] = useState<Answer>()
  const [fixing, setFixing] = useState(false)
  const [picks, setPicks] = useState<Answers[]>([{}])
  const scroll = useRef<HTMLDivElement>(null)
  const explain = useEffectEvent(onExplain)
  const adjust = useEffectEvent(onAdjust)
  const optimize = useEffectEvent(onOptimize)
  const propose = useEffectEvent((p: Proposal) => onPlan(p.scope === 'new', p))
  useEffect(() => {
    if (!text) return
    const controller = new AbortController()
    interpret(session, controller.signal).then((answer) => {
      if (controller.signal.aborted) return
      if (answer.coordinated)
        optimize({ request: answer.coordinated, origin: answer.origin, prompt: text })
      else if (answer.adjustment) adjust({ ...answer.adjustment, provider: answer.origin, prompt: text })
      else if (answer.explain) explain()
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
  const requested = review.loading || review.failed ? undefined : review.value
  const adjusted = useWalking(
    useCallback(
      () => (fixing && requested?.kind === 'preview' ? adjustedPreview(source, requested) : undefined),
      [fixing, requested, source],
    ),
  )
  const fixed = fixing && !adjusted.failed && adjusted.value
  const decision = adjusted.loading ? undefined : fixed || requested
  useLayoutEffect(() => {
    onPreview(decision?.kind === 'preview' ? decision : undefined)
  }, [decision, onPreview])
  const count = source.days[day]?.stops.length ?? 0
  const examples = [
    ...(count
      ? ['Move stop 1 to 10:30 am', 'Replace the last stop with a café', 'Make stop 1 45 minutes']
      : []),
    ...(count > 1
      ? [
          'Lock stop 1 and make stop 2 50 minutes',
          'Swap stops 1 and 2',
          'Make day ' + day + ' less busy',
          'Reduce walking on day ' + day,
          'We’re running 30 minutes late after stop 1',
        ]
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
              Start a new trip or ask for up to six changes together. Say “move it” to refer to your last
              edit.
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
            {(review.loading || adjusted.loading) && (
              <p role="status">Checking travel times for this change…</p>
            )}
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
                  {!result?.intent && !result?.operations && !result?.error && (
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
                      onClick={() =>
                        setPicks((list) => {
                          const previous = list.at(-1)!
                          const index = decision.step ?? 0
                          return [...list, { ...previous, [index]: { ...previous[index], ...pick } }]
                        })
                      }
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
                {decision.steps ? (
                  <ol className="edit-steps">
                    {decision.steps.map((s, i) => (
                      <li key={i}>
                        <strong>
                          {s.title} · {s.scope}
                        </strong>
                        <span>
                          {s.before} → {s.after}
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <div className="edit-diff">
                    <div>
                      <em>Now</em>
                      {decision.before}
                    </div>
                    <ArrowDown size={16} />
                    <div>
                      <em>{fixed ? 'Originally requested' : 'Proposed'}</em>
                      {decision.after}
                    </div>
                  </div>
                )}
                {decision.warnings.map((s, i) => (
                  <p className="edit-warning" key={i}>
                    <TriangleAlert size={16} />
                    {s}
                  </p>
                ))}
                {(decision.warnings.length > 0 || fixing) && !decision.hotel && (
                  <>
                    {fixing && !fixed && (
                      <p className="trip-small">
                        I couldn’t fit every stop on a conflicting day. Try a different place or adjust
                        the day’s hours.
                      </p>
                    )}
                    {fixed && (
                      <p>
                        <strong>Revised times</strong>
                      </p>
                    )}
                    <button className="small-action" onClick={() => setFixing(!fixing)}>
                      {fixing ? 'Back to requested times' : 'Suggest a time fix'}
                    </button>
                  </>
                )}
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
              <button
                className="text-action"
                onClick={() => {
                  setFixing(false)
                  setPicks((t) => t.slice(0, -1))
                }}
              >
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
            {fixed ? 'Apply with fix' : decision.steps ? 'Apply all' : 'Apply change'}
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
