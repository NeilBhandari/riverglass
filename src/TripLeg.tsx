import { useCallback, useState } from 'react'
import { Alerts } from './LiveLeg.tsx'
import { describeAvoid, type DetourRequest } from './detour.ts'
import { RouteRibbon } from './RouteRibbon.tsx'
import { rideColor, type Section } from './routeTrack.ts'
import { regionalPair, citywide, streetApproaches } from './cityData.ts'
import {
  Bike,
  Car,
  ChevronDown,
  ChevronRight,
  Footprints,
  TrainFront,
  BusFront,
  Accessibility,
} from 'lucide-react'
import { labels, type Connection, type Plan } from './itinerary.ts'
import { walkingLeg, useWalking } from './walkClient.ts'
import { priorities, isPriority, type Priority } from '../shared/profile.ts'
import { profileRequirements } from './venueInfo.ts'
import { fareQuote, taps, dollars } from './ctaFare.ts'
import type { Mode, Walk } from './walkEngine.ts'
import './tripLeg.css'

const icons = {
  walk: Footprints,
  drive: Car,
  train: TrainFront,
  bike: Bike,
  bus: BusFront,
  access: Accessibility,
  fastest: TrainFront,
  cheapest: TrainFront,
  fewest: TrainFront,
  least: TrainFront,
}
const modes = ['walk', 'drive', 'train', 'bike'] as const
const distance = (n: number) => (n < 1000 ? n + ' m' : (n / 1000).toFixed(2) + ' km')
const preferred = (transport: Plan['profile']['transport']) =>
  transport === 'Public transit'
    ? 'train'
    : transport === 'Drive'
      ? 'drive'
      : transport === 'Bike'
        ? 'bike'
        : undefined

type Props = {
  reroute: (request: DetourRequest) => void
  clearDetour: () => void
  connection?: Connection
  profile: Plan['profile']
  start: (fraction?: number) => void
  sections?: Section[]
  compact: boolean
  select: (mode: Mode) => void
  enabled: boolean
  pending: boolean
  walk?: Walk
}

// Looking at the regular comparisons must not pull citywide transit data.
function TransitChoice({
  item,
  connection,
  select,
  enabled,
  walk,
}: Pick<Props, 'select' | 'walk' | 'enabled'> & { item: 'bus' | 'access'; connection: Connection }) {
  const [requested, setRequested] = useState(false)
  const { mode, from, to, date, departure } = connection
  const active = mode === item
  const compare = useCallback(
    () => (requested && !active && enabled ? walkingLeg(from, to, item, date, departure) : undefined),
    [requested, active, enabled, from, to, item, date, departure],
  )
  const { value, loading, failed, retry } = useWalking(compare, enabled)
  const option = active ? walk : value
  const Glyph = icons[item]
  const unavailable = requested && !active && !loading && !failed && !value
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={active || !enabled || loading || unavailable}
      title={option?.detail}
      onClick={() => (failed ? retry() : option ? select(item) : setRequested(true))}
    >
      <Glyph size={16} />
      <span>{labels[item]}</span>
      <b>
        {option
          ? (active ? '' : 'Use · ') + option.minutes + ' min'
          : failed
            ? 'Retry'
            : loading
              ? 'Checking…'
              : unavailable || active
                ? 'No route'
                : 'Check'}
      </b>
    </button>
  )
}

function CompareCTA({
  connection,
  walk,
  profile,
  enabled,
  select,
}: Pick<Props, 'walk' | 'profile' | 'enabled' | 'select'> & { connection: Connection }) {
  const [open, setOpen] = useState(false)
  const [pick, setPick] = useState<Priority>(
    isPriority(connection.mode) ? connection.mode : (profile.routeBy ?? 'fastest'),
  )
  const { from, to, mode, date, departure } = connection
  const accessible = profileRequirements(profile).access
  const query = useCallback(
    () =>
      open && enabled && !isPriority(mode)
        ? walkingLeg(from, to, 'fastest', date, departure, profile.maxWalk, accessible)
        : undefined,
    [open, enabled, mode, from, to, date, departure, profile.maxWalk, accessible],
  )
  const { value, loading, failed, retry } = useWalking(query, enabled)
  const choices = (isPriority(mode) ? walk : value)?.choices
  const result = choices?.[pick]
  const baseline = choices?.fastest
  const comparison =
    result && baseline && pick !== 'fastest'
      ? [
          result.fare < baseline.fare && 'Save ' + dollars(baseline.fare - result.fare),
          result.walking < baseline.walking && baseline.walking - result.walking + ' min less walking',
          result.changes < baseline.changes &&
            baseline.changes -
              result.changes +
              ' fewer transfer' +
              (baseline.changes - result.changes === 1 ? '' : 's'),
          result.minutes > baseline.minutes && result.minutes - baseline.minutes + ' min longer',
        ]
          .filter(Boolean)
          .join(' · ')
      : ''
  return (
    <div className="cta-compare">
      <button type="button" className="cta-title" aria-expanded={open} onClick={() => setOpen(!open)}>
        <BusFront size={15} /> <TrainFront size={15} /> Compare CTA routes <ChevronDown size={14} />
      </button>
      {open && (
        <div className="cta-result" aria-live="polite">
          <label>
            Prioritize{' '}
            <select
              aria-label="CTA priority"
              value={pick}
              onChange={(e) => setPick(e.target.value as Priority)}
            >
              {priorities.map((k) => (
                <option key={k} value={k}>
                  {labels[k]}
                </option>
              ))}
            </select>
          </label>
          {failed ? (
            <button type="button" onClick={retry}>
              Retry CTA search
            </button>
          ) : loading ? (
            'Checking bus and train connections…'
          ) : result ? (
            <>
              <strong>
                {result.lines} · {result.minutes} min
              </strong>
              <div>
                {result.walking} min walking ·{' '}
                {result.changes
                  ? result.changes + (result.changes === 1 ? ' transfer' : ' transfers')
                  : 'Direct'}{' '}
                · {dollars(result.fare)}
              </div>
              <div>Adult fare · scheduled options{accessible ? ' · accessible stations' : ''}</div>
              {pick !== 'fastest' && (
                <div>{comparison ? comparison + ' vs. fastest' : 'Also the fastest option'}</div>
              )}
              <button
                className="cta-apply"
                type="button"
                disabled={mode === pick}
                onClick={() => {
                  select(pick)
                  setOpen(false)
                }}
              >
                {mode === pick ? 'Selected' : 'Use this route'}
              </button>
            </>
          ) : (
            <div>
              No matching CTA route
              {profile.maxWalk ? ' within ' + profile.maxWalk + ' min of walking' : ''}.
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function TripLeg({
  reroute,
  clearDetour,
  connection,
  profile,
  start,
  select,
  enabled,
  pending,
  walk,
  sections,
  compact,
}: Props) {
  const [show, setShow] = useState<boolean>()
  const { mode = 'walk', from, to, date, departure } = connection ?? {}
  const preference = preferred(profile.transport)
  const automatic =
    mode !== 'walk' ||
    (walk?.minutes ?? 0) >= (profile.walking === 'Short walks' || preference ? 10 : 25)
  const expanded =
    show ??
    (automatic && !isPriority(mode) && mode !== 'bus' && mode !== 'access' && !regionalPair(from, to))
  const calculate = useCallback(() => {
    const options: Partial<Record<Mode, Walk>> = {}
    if (from && to && expanded && enabled) {
      for (const choice of modes) {
        if (choice === mode || (choice === 'drive' && profile.noDrive)) continue
        const value = walkingLeg(from, to, choice, date, departure)
        if (value) options[choice] = value
      }
    }
    return options
  }, [from, to, expanded, enabled, date, departure, mode, profile.noDrive])
  const { value, loading, failed, retry } = useWalking(calculate, enabled && expanded)
  const Icon = icons[mode]
  if (!connection || pending)
    return (
      <div className="walk-leg">
        <Footprints size={13} />
        {pending ? 'Checking route…' : walk?.minutes === 0 ? 'Same location' : 'Travel time unknown'}
      </div>
    )
  const name = labels[mode]
  const description = walk?.detail
  const train = mode === 'train' ? walk : value.train
  const isBus = walk?.rides?.some((r) => r.vehicle === 'bus')
  const isTrain = walk?.rides?.some((r) => r.vehicle === 'train')
  const kind = isPriority(mode)
    ? isBus && isTrain
      ? 'bus + train'
      : isBus
        ? 'bus + walk'
        : 'train + walk'
    : mode === 'access'
      ? 'train + walk'
      : name.toLowerCase()
  return (
    <div className="travel-leg" data-mode={mode}>
      <div className="travel-head">
        {walk?.points.length ? (
          <button
            type="button"
            className="walk-leg"
            title={mode === 'walk' ? 'Jump to this walk' : 'Jump to this route'}
            onClick={() => start()}
          >
            <Icon size={14} />
            <span>
              {walk.minutes} min {kind} · {distance(walk.meters)}
            </span>
            <ChevronRight size={13} />
          </button>
        ) : (
          <span className="walk-leg">
            {mode === 'walk' ? 'Travel time unknown' : name + ' unavailable'}
          </span>
        )}
        <button
          type="button"
          className="travel-toggle"
          aria-expanded={expanded}
          onClick={() => setShow(!expanded)}
        >
          {expanded ? 'Hide' : 'Compare'}
          <ChevronDown size={13} />
        </button>
      </div>
      {sections && sections.length > 1 && <RouteRibbon sections={sections} seek={start} />}
      {connection.avoid && (
        <div className="travel-note active-detour">
          Detour ·{' '}
          {connection.avoid
            .map((k) => (k === 'doors' ? describeAvoid(k) : 'Avoid ' + describeAvoid(k)))
            .join(' · ')}
          <button type="button" onClick={clearDetour}>
            Clear detour
          </button>
          {expanded && <small>Switching to a different mode clears the detour.</small>}
        </div>
      )}
      {connection.trainFallback && !expanded && (
        <div className="travel-note">No suitable transit. Showing a walk.</div>
      )}
      {walk && (streetApproaches.has(connection.from) || streetApproaches.has(connection.to)) && (
        <div className="travel-note">
          Route uses the nearest mapped street. Allow extra time between the street and the entrance.
        </div>
      )}
      {expanded && (
        <div
          className="travel-choices"
          role="group"
          aria-label="Compare travel times"
          aria-busy={loading}
        >
          {modes
            .filter((item) => item !== 'drive' || !profile.noDrive)
            .map((item) => {
              const Glyph = icons[item]
              const option = item === mode ? walk : value[item]
              const state = option ? option.minutes + ' min' : loading ? '…' : '—'
              return (
                <button
                  type="button"
                  key={item}
                  aria-label={
                    labels[item] + ', ' + (option ? state : loading ? 'checking' : 'unavailable')
                  }
                  aria-pressed={mode === item}
                  title={option?.detail ?? labels[item]}
                  disabled={!option?.points.length}
                  onClick={() => {
                    if (mode !== item) select(item)
                  }}
                >
                  <Glyph size={16} />
                  <span>{labels[item]}</span>
                  <b>{state}</b>
                </button>
              )
            })}
        </div>
      )}
      {expanded && citywide && (
        <div className="travel-choices transit-choices" role="group" aria-label="More CTA options">
          {(['bus', 'access'] as const).map((item) => (
            <TransitChoice
              key={connection.key + date + departure + item}
              {...{ item, connection, walk, enabled, select }}
            />
          ))}
        </div>
      )}
      {(expanded || regionalPair(from, to) || isPriority(mode)) && citywide?.routing?.bus && (
        <CompareCTA
          key={connection.key + date + departure}
          {...{ connection, walk, profile, enabled, select }}
        />
      )}
      {!walk && isPriority(mode) && (
        <div className="travel-note">
          No CTA option found{profile.maxWalk ? ' within ' + profile.maxWalk + ' min of walking' : ''}.
          Compare other modes or adjust your preferences.
        </div>
      )}
      {walk?.rides ? (
        <details className="train-plan" key={mode} open={!compact}>
          <summary>
            {walk.rides.length === 1
              ? 'Direct'
              : walk.rides.length - 1 + (walk.rides.length === 2 ? ' transfer' : ' transfers')}{' '}
            · {walk.walkMinutes} min walking · {dollars(fareQuote(taps(walk.rides)).regular)}
          </summary>
          {walk.rides.map((ride, i) => (
            <div key={i}>
              <span>
                <Footprints size={12} />
                {ride.approach}
                {ride.transferMinutes &&
                  ' · ' +
                    ride.transferMinutes +
                    (isBus && isTrain
                      ? ' min between rides'
                      : isBus
                        ? ' min between buses'
                        : ' min between trains')}
              </span>
              <div className="ride">
                {ride.vehicle === 'bus' ? (
                  <BusFront size={14} color={rideColor(ride)} />
                ) : (
                  <TrainFront size={14} color={rideColor(ride)} />
                )}
                <div>
                  <strong>
                    {ride.line}
                    {ride.vehicle === 'train' && ' Line'}
                  </strong>{' '}
                  at {ride.board}
                  <div>
                    {ride.from} → {ride.to} · {ride.alight}
                    {' · '}
                    {ride.stops} {ride.stops === 1 ? 'stop' : 'stops'}
                  </div>
                  {ride.entry && <div className="travel-note">Board · {ride.entry}</div>}
                  {ride.exit && <div className="travel-note">Exit · {ride.exit}</div>}
                </div>
              </div>
            </div>
          ))}
          <span>
            <Footprints size={12} />
            {walk.exitMinutes} min walk to your stop
          </span>
          <div className="travel-note">
            {walk.service} · Chicago time · CTA timetable, no live delays
            <small>
              This leg · {dollars(fareQuote(taps(walk.rides)).regular)} per adult with Ventra.{' '}
              <a href="https://www.transitchicago.com/fares/" target="_blank" rel="noreferrer">
                CTA fares
              </a>
            </small>
            {walk.steps && <small>Includes mapped stairs.</small>}
            {isBus && <small>Curb access unverified.</small>}
            {walk.accessible && isTrain && (
              <small>
                CTA accessible stations · avoids mapped stairs. Check sidewalks, transfers and{' '}
                <a
                  href="https://www.transitchicago.com/alerts/elevators/"
                  target="_blank"
                  rel="noreferrer"
                >
                  elevator status
                </a>{' '}
                before leaving.
              </small>
            )}
          </div>
          <Alerts
            rides={walk.rides}
            reroute={citywide?.routing.bus ? reroute : undefined}
            date={connection.date}
          />
        </details>
      ) : (
        description && <div className="travel-note">{description} · no live traffic</div>
      )}
      {expanded &&
        enabled &&
        !loading &&
        (failed ? (
          <div className="travel-note" role="status">
            Some estimates didn’t load.{' '}
            <button type="button" onClick={retry}>
              Retry
            </button>
          </div>
        ) : mode === 'access' || mode === 'bus' || isPriority(mode) ? null : !train ? (
          <div className="travel-note">No suitable train connection in the mapped area.</div>
        ) : (
          !description && (
            <div className="travel-note">
              {preference && value[preference]
                ? 'You prefer ' + labels[preference].toLowerCase() + '. '
                : ''}
              {train.service} · estimates only
            </div>
          )
        ))}
    </div>
  )
}
