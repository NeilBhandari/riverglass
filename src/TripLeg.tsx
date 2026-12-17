import { useCallback, useState } from 'react'
import { regionalPair } from './cityData.ts'
import { Bike, Car, ChevronDown, ChevronRight, Footprints, TrainFront } from 'lucide-react'
import { labels, type Connection, type Plan } from './itinerary.ts'
import { walkingLeg, useWalking } from './walkClient.ts'
import type { Mode, Walk } from './walkEngine.ts'
import './tripLeg.css'

const icons = { walk: Footprints, drive: Car, train: TrainFront, bike: Bike }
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

export function TripLeg({ connection, profile, start, select, enabled, pending, walk }: Props) {
  const [show, setShow] = useState<boolean>()
  const { mode = 'walk', from, to, date, departure } = connection ?? {}
  const preference = preferred(profile.transport)
  const automatic =
    mode !== 'walk' ||
    (walk?.minutes ?? 0) >= (profile.walking === 'Short walks' || preference ? 10 : 25)
  const expanded = show ?? (automatic && !regionalPair(from, to))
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
              {walk.minutes} min {name.toLowerCase()} · {distance(walk.meters)}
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
      {walk?.rides ? (
        <div className="train-plan">
          {walk.rides.map((ride, i) => (
            <div key={i}>
              <span>
                <Footprints size={12} />
                {ride.approach}
                {ride.transferMinutes && ' · ' + ride.transferMinutes + ' min between trains'}
              </span>
              <div className="ride">
                <TrainFront size={14} />
                <div>
                  <strong>{ride.line} Line</strong> at {ride.board}
                  <div>
                    {ride.from} → {ride.to} · {ride.alight}
                    {' · '}
                    {ride.stops} {ride.stops === 1 ? 'stop' : 'stops'}
                  </div>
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
        ) : !train ? (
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
