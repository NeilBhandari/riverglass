// The synchronous Node reference is used by fixtures and parity tests.
// Vite resolves the browser implementation to walkClient.ts.
import { streetIds, streetLeg } from './streetRouting.ts'
import { gunzipSync, strFromU8 } from 'fflate'
import data from './data/pedestrian.json' with { type: 'json' }
import type { Point } from './geo.ts'

type Row = ([seconds: number, meters: number, shape: string] | null)[]
const index = new Map(data.ids.map((id, i) => [id, i]))
const cache = new Map<number, Row>()

import type { Mode, Walk } from './walkEngine.ts'
import { decode } from './walkRow.ts'
// This synchronous fixture has no rail timetable.
export const trainUnavailable = (
  _from: string,
  _to: string,
  _date: string,
  _departure: number,
  _mode: Mode = 'train',
  _maxWalk?: number,
  _accessible?: boolean,
) => false
export function walkingLeg(
  from?: string,
  to?: string,
  mode: Mode = 'walk',
  _date = '',
  _departure = 540,
  _maxWalk?: number,
  _accessible?: boolean,
  _avoid?: string[],
): Walk | undefined {
  if (mode !== 'walk') return
  if (!from || !to) return
  if (from === to) return { minutes: 0, meters: 0, points: [] as Point[] }
  const i = index.get(from),
    j = index.get(to)
  if (i === undefined || j === undefined) return streetLeg(from, to)
  // Only decompress rows needed by the currently displayed day.
  let row = cache.get(i)
  if (!row) {
    const bytes = Uint8Array.from(atob(data.rows[i]), (c) => c.charCodeAt(0))
    row = JSON.parse(strFromU8(gunzipSync(bytes))) as Row
    if (cache.size >= 16) cache.delete(cache.keys().next().value!)
    cache.set(i, row)
  }
  const entry = row[j]
  if (!entry) return
  return { minutes: Math.ceil(entry[0] / 60), meters: entry[1], points: decode(entry[2]) }
}

export const routedIds = [...new Set([...data.ids, ...streetIds])]
export const coreIds = new Set(data.ids)
