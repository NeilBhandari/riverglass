import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Crosshair, Pause, Play, Route, X, ChevronDown } from 'lucide-react'
import { isPriority } from '../shared/profile.ts'
import { advance, along, type Jump, type RouteLeg, type Trace } from './routeTrack.ts'
import './routePlayer.css'

type Props = { track: RouteLeg[]; jump: Jump; trace: Trace; close: () => void }
const distance = (m: number) => (m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(2) + ' km')

export function RoutePlayer({ track, jump, trace, close }: Props) {
  const [cursor, setCursor] = useState({ ...jump, playing: false })
  const active = useRef(trace)
  active.current = trace
  const { index, fraction, playing } = cursor
  const leg = track[index]
  const show = (spot: Jump, snap: boolean) => {
    const line = track[spot.index]
    active.current(along(line, spot.fraction), along(line, spot.fraction + 120 / line.meters), snap)
  }
  function seek(spot: Jump) {
    setCursor({ ...spot, playing: false })
    show(spot, true)
  }
  useLayoutEffect(() => {
    seek(jump)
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
        setCursor((c) => (c.playing ? advance(track, c, Math.min(elapsed, 140) * 0.036) : c))
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [track, playing])
  const arrived = fraction >= 1
  const gap = arrived && track[index + 1] && !track[index + 1].connected
  const played = Math.round(leg.meters * fraction)
  return (
    <section className="route-player" aria-label="Walking route preview">
      <div className="route-heading">
        <Route size={16} />
        <strong>Route preview</strong>
        <em>
          {index + 1} of {track.length}
        </em>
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
            const start = arrived ? { index, fraction: 0 } : cursor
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
          : 'Tap the line on the map or the bar to jump.'}
      </p>
    </section>
  )
}
