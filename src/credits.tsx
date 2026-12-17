import compressionLicense from '../node_modules/fflate/LICENSE?raw'
import { citywide, exportCity } from './cityData.ts'
import { exportNetwork } from './walkClient.ts'
import chronoLicense from '../node_modules/chrono-node/LICENSE.txt?raw'
import licenses from '../licenses/NOTICE.txt?raw'
import { X } from 'lucide-react'
import { useEffect, useRef } from 'react'
declare const __LANDMARK_PHOTOS__: string[]
import { stops, city, neighborhoods } from './district.ts'
import { exportOverview } from './overview.ts'
import { exportTiles } from './neighborhoods.ts'
import { walk } from './walk.ts'
function downloadData() {
  const raw = JSON.stringify({
    attribution: '© OpenStreetMap contributors',
    license: 'https://opendatacommons.org/licenses/odbl/1-0/',
    city: { ...city, places: city.places.filter((p) => !p.id.startsWith('station/')) },
    citywide: exportCity(),
    walk,
    walkingNetwork: exportNetwork(),
    neighborhoods,
    overview: exportOverview(),
    detail: exportTiles(),
  })
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'riverglass-osm-odbl.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 3000)
}
export const pictures = __LANDMARK_PHOTOS__
const sources = [
  ['Chicago_Theatre_blend.jpg', 'Daniel Schwen', 'by-sa/4.0'],
  ['London_Guarantee_Building_-_Chicago_(51556707545).jpg', 'ajay_suresh', 'by/2.0'],
  ['Wrigley_Building_clock_tower_at_blue_hour,_Chicago.jpg', 'Norbert Nagel', 'by-sa/4.0'],
  ['Tribune_Tower,_Chicago.jpg', 'Julian Lupyan', 'zero/1.0'],
]
export const attribution = 'https://www.openstreetmap.org/copyright'
export const external = { target: '_blank', rel: 'noopener noreferrer' }
export function Credits({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <article>
        <button className="icon right" aria-label="Close information" onClick={close}>
          <X />
        </button>
        <small>Chicago • {citywide ? 'Citywide map' : 'Central neighborhoods'}</small>
        <h2>Exploring Riverglass</h2>
        <p>
          In Skyline, drag to orbit, use the arrows to switch viewpoints and move the slider to preview
          daylight, sunset or night. Lighting is illustrative and does not track the local clock or
          weather.
        </p>
        <p>
          On the map, drag one finger to move around, pinch to zoom or slide two fingers together to
          orbit. Tap a building to see its map record. With a mouse, drag to pan, right-drag to orbit and
          scroll to zoom.
        </p>
        <p>
          With the map focused, use arrow keys to pan, Shift with arrows to orbit, and + or − to zoom.
          Press / to search and Esc to go back. The preview follows your device’s reduced motion setting.
        </p>
        <h3>How the city was built</h3>
        <p>
          Real footprints, riverbanks and streets come from{' '}
          <a {...external} href={attribution}>
            © OpenStreetMap contributors
          </a>
          , under the{' '}
          <a {...external} href="https://opendatacommons.org/licenses/odbl/1-0/">
            ODbL 1.0
          </a>
          . The neighborhood expansion uses the{' '}
          <a {...external} href="https://download.bbbike.org/osm/bbbike/Chicago/">
            BBBike Chicago extract
          </a>
          , processed on December 16, 2026. Buildings use tagged heights, a 3 m per floor estimate or a
          display default of 4–12 m based on building type. Façades, roofs, colors, tree shapes and
          bridge elevations are illustrative.
        </p>
        <button className="next" onClick={downloadData}>
          Download map and route data · ODbL
        </button>
        <p>
          The self-guided walk uses an approximate {walk.engine} pedestrian route. Dashes show parts
          hidden behind buildings. The estimate excludes stops. It includes stairs and does not check
          closures. For itinerary walks, Riverglass uses saved Valhalla routes in the original district
          and searches nearby mapped paths for other trips. Pins connect to nearby street points.
          Entrances, access and current conditions may differ. Hotel listings are map records and may be
          outdated. Rates and availability are unknown.
        </p>
        <p>
          The guide combines mapped features with listings from the{' '}
          <a {...external} href="https://www.chicagoparkdistrict.com/park-finder">
            Chicago Park District
          </a>
          ,{' '}
          <a {...external} href="https://data.cityofchicago.org/d/x8fc-8rcq">
            Chicago Public Library
          </a>
          ,{' '}
          <a {...external} href="https://data.cityofchicago.org/d/we8h-apcf">
            Mural Registry
          </a>{' '}
          and{' '}
          <a {...external} href="https://data.cityofchicago.org/d/uct4-hrvh">
            Chicago Landmarks
          </a>
          . Riverglass adapted these public records independently. Confirm current access with each
          venue.
        </p>
        <p>
          Driving and cycling estimates use mapped streets and assumed speeds. They exclude live traffic,
          bridge openings and bike availability. Train estimates use a saved schedule and mapped walks.
          Data provided by Chicago Transit Authority. Riverglass is independent of CTA.{' '}
          <a {...external} href="https://www.transitchicago.com/developers/gtfs/">
            Schedule data
          </a>
          {' · '}
          <a {...external} href="https://www.transitchicago.com/developers/terms/">
            CTA terms
          </a>
        </p>
        <p>
          Riverglass uses the procedural geometry and window shaders from{' '}
          <a
            {...external}
            href="https://github.com/YusufEminoglu/osm_3d_model/tree/8e37270988e5976ee5e83152319b902b5d64f0dc"
          >
            Yusuf Eminoglu’s 3D OSM Model
          </a>
          . The local data pipeline, batching, map interaction, discovery and animated walk are built for
          this viewer.
        </p>
        <h3>Photography</h3>
        <p>Wikimedia Commons thumbnails are cropped for display under their original licenses.</p>
        {sources.map(([file, author, lic], i) => (
          <p key={file}>
            <a {...external} href={'https://commons.wikimedia.org/wiki/File:' + file}>
              {stops[i].name}
            </a>{' '}
            · {author} ·{' '}
            <a
              {...external}
              href={
                'https://creativecommons.org/' + (i === 3 ? 'publicdomain/' : 'licenses/') + lic + '/'
              }
            >
              {['CC BY-SA 4.0', 'CC BY 2.0', 'CC BY-SA 4.0', 'CC0 1.0'][i]}
            </a>
          </p>
        ))}
        <details>
          <summary>Software licenses</summary>
          <pre>
            {licenses}
            {'\nchrono-node\n'}
            {chronoLicense}
            {'\nfflate\n'}
            {compressionLicense}
          </pre>
        </details>
      </article>
    </dialog>
  )
}
