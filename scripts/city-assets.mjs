import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gzipSync, gunzipSync } from 'node:zlib'
import manifest from '../src/data/citywide.json' with { type: 'json' }
import transit from '../src/data/transit.json' with { type: 'json' }

export function centralHours(walk) {
  const records = JSON.parse(
    gunzipSync(readFileSync(new URL('../public/riverglass-city/' + manifest.guide, import.meta.url))),
  )
  const ids = new Set([...walk.ids, ...Object.keys(walk.anchors)])
  return Object.fromEntries(
    Object.entries(records)
      .filter(([id, row]) => ids.has(id) && row[4])
      .map(([id, row]) => [id, row[4]]),
  )
}
export function cityAssets(walk) {
  const {
    sections,
    places,
    bounds,
    buildings,
    stations,
    near,
    access,
    road,
    rail,
    walk: foot,
    districts,
  } = manifest
  const ids = Object.keys(walk.anchors)
  if (
    manifest.base !== walk.sha256 ||
    ids.length !== manifest.main ||
    createHash('sha256').update(ids.join('\n')).digest('hex') !== manifest.anchorHash
  )
    throw Error('City networks must match the central endpoints')
  if (transit.rail !== rail || transit.feed !== manifest.feed || transit.pbf !== manifest.pbf)
    throw Error('Rebuild bus and station data with scripts/transit.py')
  const routing = { near, access, road, rail, walk: foot, bus: transit.bus, entries: transit.entries }
  const raw = JSON.stringify({
    backdrop: manifest.backdrop,
    sections,
    // Keep similar values together for gzip without rounding coordinates.
    columns: places[0].map((_, i) => places.map((row) => row[i])),
    nearby: manifest.nearby,
    guide: manifest.guide,
    bounds,
    buildings,
    stations,
    routing,
    districts,
  })
  return gzipSync(raw, { level: 9 }).toString('base64')
}

export function cityFiles() {
  return [
    transit.bus,
    transit.entries,
    ...transit.routes,
    manifest.backdrop,
    manifest.guide,
    manifest.walk,
    manifest.rail,
    manifest.road,
    manifest.access,
    manifest.districts[0],
    ...Object.values(manifest.near),
    ...Object.values(manifest.sections).map((row) => row[0]),
  ]
}

export function offlineCity() {
  const files = Object.fromEntries(
    cityFiles().map((name) => [name, readFileSync('public/riverglass-city/' + name).toString('base64')]),
  )
  return '<script>globalThis.riverglassCity=' + JSON.stringify(files) + '</script>'
}
