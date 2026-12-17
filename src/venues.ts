import type { Place } from './geo.ts'

// A program can share a building with another venue. Give each listing a stable
// public identity and its own visitor address. Points are near the street-facing
// side of OSM ways 210329366 and 210679604, not promises of exact entrances.
export type Listing = Place & {
  address: string
  area: string
  keywords: string
  related: string
  preview: string
  duration: number
  earliest?: number
  closed?: number[]
  maxGroup?: number
  detail: string
}
export const additions: Listing[] = [
  {
    id: 'visit/scratchpad-chicago',
    name: 'ScratchPad Chicago',
    type: 'stationery_shop',
    address: '3324 N Clark St',
    area: 'Lake View',
    point: [-87.65309, 41.94219],
    site: 'https://scratchpadchicago.com/',
    keywords: 'stationery shop paper gifts cards crafts shopping',
    related: 'cat lovers cats kittens felines',
    preview: 'cat-themed stationery and gifts',
    detail: 'Cat-themed stationery · Usually Wed–Sun · Check holiday hours',
    duration: 30,
    earliest: 660,
    closed: [1, 2],
  },
  {
    id: 'visit/reading-buddies',
    name: 'Reading Buddies at Anti-Cruelty',
    type: 'shelter_activity',
    address: '510 N LaSalle St',
    area: 'Near North Side',
    point: [-87.632825, 41.89136],
    site: 'https://anticruelty.org/reading-buddy',
    keywords: 'reading book animal shelter rescue literacy',
    related: 'cats kittens dogs pets',
    preview: 'read to shelter pets when space is available',
    detail:
      'Read to shelter pets · Up to 3 · Under 18 with parent or guardian · Cat visits depend on space',
    duration: 30,
    earliest: 720,
    maxGroup: 3,
  },
]
export const byId = new Map(additions.map((v) => [v.id, v]))
