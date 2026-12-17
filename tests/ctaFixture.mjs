import { readFileSync } from 'node:fs'
import city from '../src/data/citywide.json' with { type: 'json' }
import transit from '../src/data/transit.json' with { type: 'json' }
import streets from '../src/data/streets.json' with { type: 'json' }
import { regionalRouter } from '../src/regionalRouting.ts'
const mall = 'way/1566949140',
  airport = 'station/40890',
  park = 'node/353790529',
  town = 'node/153480529'
const date = '2027-01-14'
export function fixture() {
  const files = []
  let size = 0
  const route = regionalRouter(
    {
      ...city,
      ...transit,
      ids: [...Object.keys(streets.anchors), ...city.places.map((p) => p[0])],
      pins: city.nearby.map(([id, , , x, y, p]) => [id, p ?? [x, y]]),
    },
    async (file) => {
      const bytes = new Uint8Array(readFileSync('public/riverglass-city/' + file))
      files.push(file)
      size += bytes.length
      return bytes
    },
  )
  const run = (
    a,
    b,
    mode = 'fastest',
    limit,
    access = false,
    start = 660,
    signal = new AbortController().signal,
    avoid,
  ) => route([a, b, mode, date, start, limit, access, avoid], signal)
  return { files, run, size: () => size }
}
export { city, transit, mall, airport, park, town, date }
