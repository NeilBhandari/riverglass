import { Footprints, BusFront, TrainFront, Car, Bike } from 'lucide-react'
import type { CSSProperties } from 'react'
import type { Section } from './routeTrack.ts'
const icons = { walk: Footprints, bus: BusFront, train: TrainFront, bike: Bike, drive: Car }

export function RouteRibbon({
  sections,
  current,
  seek,
}: {
  sections: Section[]
  current?: Section
  seek: (fraction: number) => void
}) {
  return (
    <div className="route-parts" role="group" aria-label="Jump to a route segment">
      {sections.map((part, i) => {
        const Glyph = icons[part.kind]
        const label = part.ride
          ? part.label + ' at ' + part.ride.from
          : i === 0
            ? part.label
            : sections[i + 1]?.ride
              ? 'Transfer walk'
              : 'Final walk'
        return (
          <button
            type="button"
            key={part.start}
            aria-label={'Jump to ' + label}
            title={label}
            aria-current={part === current ? 'step' : undefined}
            style={{ '--part': part.color } as CSSProperties}
            onClick={() => seek(part.fraction)}
          >
            <Glyph size={14} strokeWidth={2.3} />
            {part.ride && <span>{part.label.replace(' Line', '')}</span>}
          </button>
        )
      })}
    </div>
  )
}
