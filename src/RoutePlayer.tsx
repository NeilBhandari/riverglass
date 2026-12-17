import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Crosshair, Pause, Play, Route, X, ChevronDown, Video, ZoomIn } from 'lucide-react'
import { RouteRibbon } from './RouteRibbon.tsx'
import { isPriority } from '../shared/profile.ts'
import { advance, along, sectionAt, type Jump, type RouteLeg, type Trace } from './routeTrack.ts'
import './routePlayer.css'

type Props = { track: RouteLeg[]; jump: Jump; trace: Trace; close: () => void }
const distance = (m: number) => (m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(2) + ' km')

export function RoutePlayer({ track, jump, trace, close }: Props) {
  const [cursor, setCursor] = useState({ ...jump, playing: false })
  const active = useRef(trace)
  active.current = trace
  const { index, fraction, playing } = cursor
  const leg = track[index]
  const [speed, setSpeed] = useState(1)
  const [reduce, setReduce] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [cinematic, setCinematic] = useState(!reduce)
  const [closeUp, setCloseUp] = useState(false)
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    function change() {
      setReduce(media.matches)
      setCinematic(!media.matches)
    }
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  const current = sectionAt(leg, fraction)
  const show = (spot: Jump, snap: boolean, detail = closeUp) => {
    const line = track[spot.index]
    active.current(
      along(line, spot.fraction),
      along(line, spot.fraction + (cinematic ? 215 : 120) / line.meters),
      snap,
      cinematic && playing,
      sectionAt(line, spot.fraction).color,
      detail,
    )
  }
  function seek(spot: Jump) {
    setCursor({ ...spot, playing: false })
    show(spot, true)
  }
  useLayoutEffect(() => {
    setCursor({ ...jump, playing: !!jump.play })
    show(jump, true)
  }, [jump])
  useLayoutEffect(() => () => active.current(), [])
  useLayoutEffect(() => {
    show(cursor, false)
  }, [cursor])
  useEffect(() => {
    if (!playing) return
    let previous = performance.now(),
      frame = 0
    function tick(now: number) {
      const elapsed = now - previous
      if (elapsed >= 30) {
        previous = now
        setCursor((c) => {
          if (!c.playing) return c
          // Limit each leg's preview duration while preserving its full geometry.
          const leg = track[c.index]
          const ms = Math.max(6000, Math.min(22000, leg.meters * 18))
          const next = advance(track, c, (Math.min(elapsed, 140) * speed * leg.meters) / ms)
          return next.index === c.index ? next : { index: c.index + 1, fraction: 0, playing: true }
        })
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [track, playing, speed])
  const arrived = fraction >= 1
  const gap = arrived && track[index + 1] && !track[index + 1].connected
  const played = Math.round(leg.meters * fraction)
  return (
    <section className="route-player" aria-label="Route preview">
      <div className="route-heading">
        <Route size={16} />
        <strong>Route preview</strong>
        <em>
          {index + 1} of {track.length}
        </em>
        <button
          className="icon route-detail"
          title="Close-up route view"
          aria-label="Close-up route view"
          aria-pressed={closeUp}
          onClick={() => {
            setCloseUp(!closeUp)
            show(cursor, true, !closeUp)
          }}
        >
          <ZoomIn size={16} />
        </button>
        <button
          className="icon cinema"
          aria-pressed={cinematic}
          disabled={reduce}
          title={reduce ? 'Cinematic camera off for reduced motion' : 'Cinematic camera'}
          aria-label="Cinematic camera"
          onClick={() => {
            setCinematic(!cinematic)
            show(cursor, true)
          }}
        >
          <Video size={16} />
        </button>
        <button
          className="icon"
          title="Recenter"
          aria-label="Recenter on route"
          onClick={() => show(cursor, true)}
        >
          <Crosshair size={16} />
        </button>
        <button className="icon" title="Show whole day" aria-label="Close route preview" onClick={close}>
          <X size={16} />
        </button>
      </div>
      <label className="route-picker">
        <span>
          {leg.from} → {leg.to}
        </span>
        <ChevronDown size={15} />
        <select
          aria-label={track.some((t) => t.mode) ? 'Jump to a travel leg' : 'Jump to a walking leg'}
          value={index}
          onChange={(e) => seek({ index: Number(e.target.value), fraction: 0 })}
        >
          {track.map((l, i) => (
            <option value={i} key={l.slot}>
              {i + 1}. {l.from} → {l.to}
            </option>
          ))}
        </select>
      </label>
      {leg.sections.length > 1 && (
        <RouteRibbon
          sections={leg.sections}
          current={current}
          seek={(fraction) => seek({ index, fraction })}
        />
      )}
      {leg.waypoints?.length ? (
        <label className="route-picker">
          <span>
            {leg.waypoints.find((w) => w.fraction === fraction)?.label ??
              (isPriority(leg.mode)
                ? 'Jump to a stop or transfer'
                : leg.mode === 'bus'
                  ? 'Jump to a bus stop'
                  : 'Jump to a mapped entrance')}
          </span>
          <ChevronDown size={15} />
          <select
            aria-label="Jump to a transit stop"
            value={leg.waypoints.findIndex((w) => w.fraction === fraction)}
            onChange={(e) => seek({ index, fraction: leg.waypoints![Number(e.target.value)].fraction })}
          >
            <option value="-1" disabled>
              Choose a stop
            </option>
            {leg.waypoints.map((w, i) => (
              <option key={i} value={i}>
                {w.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className="route-scrub">
        <button
          className="route-toggle"
          aria-label={playing ? 'Pause route' : 'Play route'}
          onClick={() => {
            const start = arrived
              ? { index: index === track.length - 1 ? 0 : index, fraction: 0 }
              : cursor
            if (!playing) show(start, true)
            setCursor({ ...start, playing: !playing })
          }}
        >
          {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
        </button>
        <input
          type="range"
          aria-label="Jump along route"
          aria-valuetext={distance(played) + ' of ' + distance(leg.meters)}
          min={0}
          max={1000}
          step={1}
          value={Math.round(fraction * 1000)}
          onChange={(e) => seek({ index, fraction: Number(e.target.value) / 1000 })}
        />
        <output>{distance(played)}</output>
        <button
          type="button"
          className="route-speed"
          aria-label="Playback speed"
          title="Change playback speed"
          onClick={() => setSpeed(speed === 4 ? 1 : speed * 2)}
        >
          {speed}×
        </button>
      </div>
      <div className="route-footer">
        <button onClick={() => seek({ index, fraction: 0 })}>Start</button>
        <span>
          {distance(leg.meters)} · ~{leg.minutes} min{' '}
          {isPriority(leg.mode)
            ? 'CTA + walk'
            : leg.mode === 'train' || leg.mode === 'access'
              ? 'train + walk'
              : leg.mode === 'bus'
                ? 'bus + walk'
                : (leg.mode ?? 'walk')}
        </span>
        <button onClick={() => seek({ index, fraction: 1 })}>End</button>
      </div>
      <p>
        {gap
          ? 'The next connection is unmapped. Select another leg to continue.'
          : arrived
            ? 'Arrived at ' + leg.to
            : current.ride
              ? current.label + ' to ' + current.ride.to + ' · ' + current.ride.alight
              : leg.sections.length > 1
                ? 'Walk to ' + (leg.sections[leg.sections.indexOf(current) + 1]?.ride?.from ?? leg.to)
                : 'Tap the line on the map or the bar to jump.'}
      </p>
    </section>
  )
}
