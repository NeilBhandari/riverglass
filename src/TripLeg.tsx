import { useCallback, useState } from 'react'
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
import type { Mode, Walk } from './walkEngine.ts'
import './tripLeg.css'

const icons = {
  walk: Footprints,
  drive: Car,
  train: TrainFront,
  bike: Bike,
  bus: BusFront,
  access: Accessibility,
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
  connection?: Connection
  profile: Plan['profile']
  start: () => void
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

export function TripLeg({ connection, profile, start, select, enabled, pending, walk }: Props) {
  const [show, setShow] = useState<boolean>()
  const { mode = 'walk', from, to, date, departure } = connection ?? {}
  const preference = preferred(profile.transport)
  const automatic =
    mode !== 'walk' ||
    (walk?.minutes ?? 0) >= (profile.walking === 'Short walks' || preference ? 10 : 25)
  const expanded = show ?? (automatic && mode !== 'bus' && mode !== 'access' && !regionalPair(from, to))
  const calculate = useCallback(() => {
    const options: Partial<Record<Mode, Walk>> = {}
    if (from && to && expanded && enabled) {
      for (const choice of modes) {
        if (choice === mode) continue
        const value = walkingLeg(from, to, choice, date, departure)
        if (value) options[choice] = value
      }
    }
    return options
  }, [from, to, expanded, enabled, date, departure, mode])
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
  const isBus = mode === 'bus'
  const Vehicle = isBus ? BusFront : TrainFront
  return (
    <div className="travel-leg" data-mode={mode}>
      <div className="travel-head">
        {walk?.points.length ? (
          <button
            type="button"
            className="walk-leg"
            title={mode === 'walk' ? 'Jump to this walk' : 'Jump to this route'}
            onClick={start}
          >
            <Icon size={14} />
            <span>
              {walk.minutes} min {mode === 'access' ? 'train + walk' : name.toLowerCase()} ·{' '}
              {distance(walk.meters)}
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
      {connection.trainFallback && !expanded && (
        <div className="travel-note">No suitable train. Showing a walk.</div>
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
          {modes.map((item) => {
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
      {walk?.rides ? (
        <div className="train-plan">
          {walk.rides.map((ride, i) => (
            <div key={i}>
              <span>
                <Footprints size={12} />
                {ride.approach}
                {ride.transferMinutes &&
                  ' · ' + ride.transferMinutes + (isBus ? ' min between buses' : ' min between trains')}
              </span>
              <div className="ride">
                <Vehicle size={14} />
                <div>
                  <strong>
                    {ride.line}
                    {!isBus && ' Line'}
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
              First boarding · {isBus ? '$2.25' : walk.rides[0].from === "O'Hare" ? '$5' : '$2.50'} per
              adult with Ventra.{' '}
              <a href="https://www.transitchicago.com/fares/" target="_blank" rel="noreferrer">
                CTA fares
              </a>
            </small>
            {isBus && (
              <small>{walk.steps ? 'Includes mapped stairs. ' : ''}Curb access unverified.</small>
            )}
            {mode === 'access' && (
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
        </div>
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
        ) : mode === 'access' || mode === 'bus' ? null : !train ? (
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
