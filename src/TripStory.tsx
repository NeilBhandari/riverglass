import { useEffect, useMemo, useState } from 'react'
import { ChevronRight, X } from 'lucide-react'
import { explainWithAI } from './plannerAI.ts'
import { storyParts } from './story.ts'
import type { Plan } from './itinerary.ts'
import { requestsFor, ideasFor, type Ideas } from './traveler.ts'
import { windowLabel } from './conversation.ts'
import type { Story } from '../shared/story.ts'
import type { ReactNode } from 'react'

type Reply = { story: Story; provider: string }
const saved = new WeakMap<Plan, Map<string, Reply>>()

export function TripStory({
  plan,
  ai,
  close,
  focus,
  add,
  day,
  route,
}: {
  route?: ReactNode
  add: (day: number, id: string) => void
  day: number
  plan: Plan
  ai: boolean
  close: () => void
  focus: (day: number, id: string) => void
}) {
  const { pages, missing, privateStops } = useMemo(() => storyParts(plan), [plan])
  const interests = useMemo(() => requestsFor(plan), [plan])
  const [active, expand] = useState<number>()
  const [ideas, show] = useState<Ideas>()
  useEffect(() => {
    const entry = active === undefined ? undefined : interests[active]
    if (!entry) return
    const controller = new AbortController()
    void ideasFor(plan, entry.wish, entry.visit?.day ?? day, controller.signal).then((result) => {
      if (!controller.signal.aborted) show(result)
    })
    return () => controller.abort()
  }, [active, interests, plan, day])
  const [part, select] = useState(() =>
    Math.max(
      0,
      pages.findIndex((p) => p.rows.some((row) => row.stop.day === day)),
    ),
  )
  const [attempt, retry] = useState(0)
  const page = pages[part]
  const key = JSON.stringify(page?.body)
  const [response, setResponse] = useState<{ key: string; reply?: Reply; error?: string }>()
  const reply = ai
    ? (saved.get(plan)?.get(key) ?? (response?.key === key ? response.reply : undefined))
    : undefined
  const error = ai && response?.key === key ? response.error : undefined
  useEffect(() => {
    if (!page || !ai || saved.get(plan)?.has(key)) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      explainWithAI(page.body, controller.signal)
        .then((value) => {
          if (controller.signal.aborted) return
          const map = saved.get(plan) ?? new Map<string, Reply>()
          map.set(key, value)
          saved.set(plan, map)
          setResponse({ key, reply: value })
        })
        .catch((e) => {
          if (!controller.signal.aborted)
            setResponse({
              key,
              error:
                e instanceof Error && e.message === 'AI paused'
                  ? 'AI request limit reached.'
                  : 'AI couldn’t explain this page.',
            })
        })
    }, 100)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [ai, plan, page, key, attempt])
  const n = page?.rows[0].stop.day
  const last = page?.rows.at(-1)?.stop.day
  return (
    <section className="plan-box trip-story" aria-label="Trip breakdown">
      <div className="estimate-total">
        <strong>
          {!n
            ? 'Trip breakdown'
            : n === last
              ? 'Day ' + n + ' at a glance'
              : 'Days ' + n + '–' + last + ' at a glance'}
        </strong>
        <button className="icon" onClick={close} aria-label="Close breakdown">
          <X size={16} />
        </button>
      </div>
      {page && (
        <div aria-live="polite">
          <span className="msg-origin">
            {reply?.provider ?? (ai && !error ? 'Writing your breakdown…' : 'On device')}
          </span>
          {reply ? (
            <p className="story-lead">{reply.story.overview}</p>
          ) : (
            <p>
              {error}{' '}
              {ai && !error
                ? 'You can keep exploring while I write.'
                : 'Here’s the order of your stops and the interests they match.'}
            </p>
          )}
          {error && (
            <button
              className="small-action"
              onClick={() => {
                setResponse(undefined)
                retry(attempt + 1)
              }}
            >
              Try again
            </button>
          )}
        </div>
      )}
      {(!page || page.rows.some((row) => row.stop.day === day)) && route}
      {!!interests.length && (
        <div className="interest-list">
          <strong>Interests across the trip</strong>
          {interests.map(({ wish, visit }, i) => {
            const label = [wish.who, wish.theme, windowLabel(wish.when)]
              .filter(Boolean)
              .join(' · ')
              .replace(/^./, (c) => c.toUpperCase())
            return (
              <div className="interest" key={i}>
                <button
                  className="interest-toggle"
                  type="button"
                  aria-expanded={i === active}
                  onClick={() => {
                    show(undefined)
                    expand(active === i ? undefined : i)
                  }}
                >
                  <span>
                    <b>{label}</b>
                    <small>
                      {visit ? 'Day ' + visit.day + ' · ' + visit.item.name : 'No visit scheduled'}
                    </small>
                  </span>
                  <span>{active === i ? 'Close' : visit ? 'More ideas' : 'Find ideas'}</span>
                </button>
                {active === i && (
                  <div className="interest-choices">
                    {visit && (
                      <button className="small-action" onClick={() => focus(visit.day, visit.item.id)}>
                        Show on map
                      </button>
                    )}
                    <p role="status">{ideas?.message ?? 'Looking through the Chicago guide…'}</p>
                    {ideas?.choices.map((x) => (
                      <button key={x.id} className="story-stop" onClick={() => add(x.day, x.id)}>
                        <span>
                          <b>
                            Day {x.day} · {x.name}
                          </b>
                          <small>{x.detail}</small>
                        </span>
                        <ChevronRight size={15} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
      {page?.rows.map(({ stop, id, index, minutes }, i) => (
        <button key={i} className="story-stop" onClick={() => focus(stop.day, id)}>
          <span>
            <b>
              Day {stop.day} · Stop {index + 1} · {stop.place}
            </b>
            <small>
              {minutes} min planned · {stop.kind}
            </small>
            {stop.interests.length > 0 && <small>{stop.interests.join(' · ')}</small>}
            {reply && <span>{reply.story.reasons[i]}</span>}
          </span>
          <ChevronRight size={15} />
        </button>
      ))}
      {!!missing.length && (
        <p className="trip-warn">Use Find ideas to explore options for each unscheduled interest.</p>
      )}
      {!!privateStops && <p>Personal or unavailable stops stay off this summary.</p>}
      {page && <p>Confirm opening hours, age rules and any bookings before visiting.</p>}
      {pages.length > 1 && (
        <div className="estimate-total">
          <button
            disabled={!part}
            className="small-action"
            onClick={(e) => {
              e.currentTarget.closest('.trip-scroll')?.scrollTo(0, 0)
              select(part - 1)
            }}
          >
            Previous
          </button>
          <span>
            {part + 1} of {pages.length}
          </span>
          <button
            disabled={part === pages.length - 1}
            className="small-action"
            onClick={(e) => {
              e.currentTarget.closest('.trip-scroll')?.scrollTo(0, 0)
              select(part + 1)
            }}
          >
            Next part
          </button>
        </div>
      )}
    </section>
  )
}
