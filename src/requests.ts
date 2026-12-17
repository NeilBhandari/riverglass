import { splitEdits, editLimit, type Intent, type Fragment } from '../shared/edits.ts'
import { repairDay, conflictCount } from './suggestions.ts'
import { schedule, type Activity, type Plan } from './itinerary.ts'
import { localIntent, parseDay, stopNumber } from './editLanguage.ts'
import {
  mealIn,
  resolveEdit,
  review,
  type Choices,
  type Decision,
  type Question,
  type Preview,
  type Reference,
} from './edits.ts'

export type Operation = { intent: Intent; searches?: string[] }
export type Turn = {
  source: Plan
  day: number
  selected?: string
  memory?: Reference
  pending?: Preview
}
export type Answers = Record<number, Choices>
const pronoun =
  /^(?:it|that|this|there|that one|this one|(?:this|that|the same|the selected) (?:stop|place|visit|one))$/i
export function readOperations(text: string, fragments?: Fragment[]): Operation[] | undefined {
  const pieces = splitEdits(text)
  if (pieces.length > editLimit || (pieces.length < 2 && !fragments)) return
  if (fragments && pieces.length > fragments.length) return
  const ops: Operation[] = []
  for (const row of fragments ?? pieces.map((quote) => ({ quote }))) {
    const { quote, ...model } = row
    if (splitEdits(quote).length > 1 || /\b(?:don't|do not|never|except)\b/i.test(quote)) return
    const local = localIntent(quote)
    const intent = local ?? ('action' in model ? (model as Intent) : undefined)
    if (!intent || intent.action === 'clarify') return
    ops.push({ intent })
  }
  return ops
}
// Keep the user's requested edits in the preview. A second pass may
// propose time adjustments, but never remove, replace or unlock a stop.
export function adjustedPreview(original: Plan, requested: Preview): Preview | undefined {
  if (requested.hotel || !requested.warnings.length) return
  let plan = requested.plan
  const changes: string[] = []
  for (const n of requested.affected) {
    const view = schedule(plan, n)
    const fix = repairDay(plan, n, view)
    if (!fix) continue
    const trial = schedule(fix.plan, n)
    if (conflictCount(trial) > 0 || trial.missing > view.missing) continue
    plan = fix.plan
    changes.push(...fix.changes.map((s) => 'Day ' + n + ' · ' + s))
  }
  if (!changes.length) return
  const next = review(
    original,
    plan,
    requested.affected,
    requested.title,
    requested.before,
    requested.after,
  )
  if (next.kind !== 'preview') return
  return {
    ...requested,
    plan,
    warnings: next.warnings,
    notes: [
      ...changes,
      'I’ll fix only the times that need it. Locked visits stay put.',
      ...requested.notes.filter((s) => /meal service|Matches |price will/.test(s)),
      ...next.notes,
    ],
  }
}

const ask = (message: string): Question => ({ kind: 'question', message, options: [] })
function selectedStop(p: Plan, day: number, selected?: string) {
  if (!selected) return
  const hits = p.days[day]?.stops.flatMap((a, i) => (a.id === selected ? [i] : [])) ?? []
  return hits.length === 1 ? { day, index: hits[0] } : undefined
}
export const follows = (i: Intent) =>
  pronoun.test(i.target) || /\b(?:nearby|near (?:it|there|that)|same day)\b/i.test(i.value)

// Keep ordinal references tied to the original itinerary throughout a batch.
// Track replacements by object identity so duplicate visits remain distinct.
export function runEdits(turn: Turn, ops: Operation[], choices: Answers = {}): Decision {
  if (!ops.length || ops.length > editLimit)
    return ask('Try up to ' + editLimit + ' changes in one message.')
  const { source, day, selected, memory } = turn
  const pending = follows(ops[0].intent) ? turn.pending : undefined
  const base = pending?.plan ?? source
  let plan = base
  let focus = pending
    ? pending.reference
    : (selectedStop(plan, day, selected) ?? memory ?? source.memory)
  const previews: Preview[] = pending ? [pending] : []
  const unchanged: string[] = []
  const changed = new Map<Activity, Activity>()
  const affected = new Set(pending?.affected)
  const single = ops.length === 1 && !pending
  for (const [k, op] of ops.entries()) {
    const intent = { ...op.intent }
    const pick = { ...choices[k] }
    let current = day
    let searches = op.searches
    if (
      pronoun.test(intent.target) &&
      focus &&
      (!intent.day || parseDay(intent.day, plan.profile, day) === focus.day)
    ) {
      current = focus.day
      intent.target = 'stop ' + (focus.index + 1)
    } else if (!single && intent.action !== 'stay') {
      const n = parseDay(intent.day, base.profile, day) ?? day
      const original = base.days[n]?.stops ?? []
      for (const key of intent.action === 'swap'
        ? (['target', 'value'] as const)
        : (['target'] as const)) {
        const number = stopNumber(intent[key], original.length)
        if (!number) continue
        const first = original[number - 1]
        if (!first)
          return {
            ...ask(
              'The original plan has no stop ' + number + ' on day ' + n + '. Which stop did you mean?',
            ),
            step: k,
          }
        const index = plan.days[n]?.stops.indexOf(changed.get(first) ?? first) ?? -1
        if (index < 0)
          return ask(
            'Stop ' +
              number +
              ' on day ' +
              n +
              ' was moved or removed earlier in this request. Please clarify the next change.',
          )
        intent[key] = 'stop ' + (index + 1)
      }
    }
    if (intent.action === 'add' || intent.action === 'replace') {
      if (focus && /\b(?:nearby|near (?:it|there|that)|same day)\b/i.test(intent.value)) {
        if (!intent.day && intent.action === 'add') current = focus.day
        pick.near = plan.days[focus.day]?.stops[focus.index]?.id
        intent.value = intent.value
          .replace(/\b(?:nearby|near (?:it|there|that)|(?:on )?(?:the )?same day)\b/gi, '')
          .trim()
      }
      const value = intent.value.toLowerCase()
      const wishes =
        plan.profile.wishes?.filter((w) => w.who && value.includes('my ' + w.who.toLowerCase())) ?? []
      if (
        wishes.length === 1 &&
        /\b(?:something|somewhere|activity|place|spot)\b/.test(value) &&
        !mealIn(value)
      ) {
        intent.value = wishes[0].theme
        searches = wishes[0].searches
      }
    }
    const result = resolveEdit(plan, current, intent, pick, searches)
    if (result.kind === 'question' && result.unchanged && !single) {
      unchanged.push(result.message)
      continue
    }
    if (result.kind === 'question')
      return {
        ...result,
        step: k,
        message: (single ? '' : 'Change ' + (k + 1) + ' of ' + ops.length + ' · ') + result.message,
      }
    if (single) return result
    previews.push(result)
    for (const d of result.affected) affected.add(d)
    if (result.reference) {
      const ref = result.reference
      const after = result.plan.days[ref.day].stops[ref.index]
      for (const n of result.affected) {
        const old = plan.days[n]?.stops ?? []
        const lost = old.filter((s) => !result.plan.days[n]?.stops.includes(s))
        if (lost.length === 1) {
          for (const [key, value] of changed) if (value === lost[0]) changed.set(key, after)
          changed.set(lost[0], after)
        }
      }
    }
    focus = result.reference
    plan = result.plan
  }
  if (!previews.length) return ask(unchanged.join(' '))
  const steps = previews.flatMap(
    (p) => p.steps ?? [{ title: p.title, before: p.before, after: p.after, scope: p.scope }],
  )
  if (steps.length > editLimit)
    return ask('Apply or revise the first ' + editLimit + ' changes before adding more.')
  const days = [...affected]
  const combined = review(
    source,
    plan,
    days,
    steps.length + (steps.length === 1 ? ' change to review' : ' changes to review'),
    '',
    '',
  )
  if (combined.kind === 'question') return combined
  const last = previews.at(-1)!
  return {
    ...combined,
    steps,
    focus: last.focus,
    reference: focus,
    hotel: previews.every((p) => p.hotel),
    scope:
      days.length === 1 ? 'Day ' + days[0] + ' only' : 'Days ' + days.sort((a, b) => a - b).join(', '),
    notes: [
      ...new Set([
        ...combined.notes,
        ...unchanged,
        ...previews.flatMap((p) =>
          p.notes.filter((s) => /price|meal|reservation|confirm|age restriction|Matches /i.test(s)),
        ),
      ]),
    ],
  }
}
