import { type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Map, Info, RotateCcw, Sun, Sunset, Moon } from 'lucide-react'
import { viewpoints } from './viewer.ts'
import { siteOrigin } from '../shared/origin.ts'
import './skyline.css'

export function PortfolioLink() {
  return (
    <a className="portfolio-link" href={siteOrigin + '/'} aria-label="Back to portfolio" title="Back to portfolio">
      <ArrowLeft size={17} aria-hidden="true" />
      <span>Portfolio</span>
    </a>
  )
}

type LightProps = { hour: number; adjust: (hour: number, animate?: boolean) => void }
const names = ['Day', 'Sunset', 'Night']
const hours = [12, 18, 22]
export function Presets({ hour, adjust }: LightProps) {
  return (
    <div className="light panel-bg" aria-label="Lighting presets" role="group">
      {[Sun, Sunset, Moon].map((Icon, i) => (
        <button
          key={i}
          className="icon"
          aria-label={names[i]}
          title={names[i]}
          aria-pressed={i === (hour < 16 ? 0 : hour < 20 ? 1 : 2)}
          onClick={() => adjust(hours[i], true)}
        >
          <Icon size={18} />
        </button>
      ))}
    </div>
  )
}
function Timebar({ hour, adjust }: LightProps) {
  const minutes = Math.round(hour * 60)
  const label =
    (Math.floor(minutes / 60) % 12 || 12) + ':' + String(minutes % 60).padStart(2, '0') + ' PM'
  return (
    <div className="timebar" role="group" aria-label="Simulated lighting">
      <output htmlFor="light-range" aria-live="off">
        {label}
      </output>
      <div className="time-line">
        <div className="time-track" />
        <input
          id="light-range"
          aria-label="Time of day"
          aria-valuetext={label}
          type="range"
          min={720}
          max={1320}
          step={5}
          value={Math.round(minutes / 5) * 5}
          onChange={(e) => adjust(Number(e.currentTarget.value) / 60)}
        />
      </div>
      <button
        className="solar"
        title="Day"
        aria-label="Day"
        aria-pressed={hour < 16}
        onClick={() => adjust(12, true)}
      >
        <Sun />
      </button>
      <button
        className="golden"
        title="Sunset"
        aria-label="Sunset"
        aria-pressed={hour >= 16 && hour < 20}
        onClick={() => adjust(18, true)}
      >
        <Sunset size={19} />
      </button>
      <button
        className="lunar"
        title="Night"
        aria-label="Night"
        aria-pressed={hour >= 20}
        onClick={() => adjust(22, true)}
      >
        <Moon />
      </button>
    </div>
  )
}
type Props = LightProps & {
  plan: ReactNode
  logo: ReactNode
  index: number
  go: (index: number) => void
  about: () => void
}
export function Skyline({ plan, logo, index, go, about, hour, adjust }: Props) {
  const length = viewpoints.length
  return (
    <section className="skyline" aria-label="Chicago skyline">
      <div className="sky-brand">
        <PortfolioLink />
        <div className="sky-name">{logo}Riverglass</div>
      </div>
      <div className="sky-actions">
        <button
          className="sky-about"
          title="About and controls"
          aria-label="About and controls"
          onClick={about}
        >
          <Info size={20} />
        </button>
        <button className="enter" aria-label="Explore map" title="Explore map" onClick={() => go(-1)}>
          <Map size={17} />
          <span className="long-label">Explore map</span>
          <span className="short-label">Map</span>
        </button>
        {plan}
      </div>
      <div className="sky-caption">
        <h1>Chicago</h1>
        <div key={index} aria-live="polite">
          {viewpoints[index].name}
        </div>
      </div>
      <Timebar hour={hour} adjust={adjust} />
      <div className="sky-views">
        <button aria-label="Reset skyline view" title="Reset skyline view" onClick={() => go(index)}>
          <RotateCcw size={17} />
        </button>
        <div className="sky-pager">
          <button
            aria-label="Previous viewpoint"
            title="Previous viewpoint"
            onClick={() => go((index + length - 1) % length)}
          >
            <ArrowLeft size={19} />
          </button>
          <span>
            0{index + 1}
            <i>/</i>0{length}
          </span>
          <button
            aria-label="Next viewpoint"
            title="Next viewpoint"
            onClick={() => go((index + 1) % length)}
          >
            <ArrowRight size={19} />
          </button>
        </div>
      </div>
    </section>
  )
}
