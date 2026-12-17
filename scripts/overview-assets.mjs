import { projection } from '../src/geo.ts'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'

// The opening cell straddles the river. Each 1.2 km square owns four
// 600 m detail cells. Never clip a building, park or road segment in two.
export function overviewAssets(offline = false) {
  const read = (name) =>
    JSON.parse(readFileSync(new URL('../src/data/' + name + '.json', import.meta.url), 'utf8'))
  const city = read('chicago'),
    directory = read('neighborhoods')
  if (city.sha256 !== directory.sha256) throw Error('Mismatched overview data')
  const { local } = projection(city.origin)
  const size = directory.size * 2
  const cell = ([x, z]) => Math.floor(x / size + 0.5) + '_' + Math.floor(z / size + 0.5)
  const parts = new Map()
  function part(key) {
    if (!parts.has(key))
      parts.set(key, { key, roads: [], greens: [], trees: [], blocks: {}, infill: [] })
    return parts.get(key)
  }
  const stopIds = new Set(['way/124873919', 'way/147399567', 'relation/17460539', 'way/150407241'])
  for (const b of city.buildings) {
    const key = cell(local(b.center))
    if (key === '0_0' || b.parts.length || stopIds.has(b.id) || (b.height || (b.levels || 4) * 3) >= 45)
      continue
    part(key).infill.push([b.id, b.rings])
    b.rings = []
  }
  // Keep a sparse, selectable silhouette in every district. Only the local
  // mesh data moves to sections. Search and saved trips retain every ID.
  for (const [key, tile] of Object.entries(directory.tiles)) {
    const [i, j] = key.split('_').map(Number)
    const owner = cell([(i + 0.5) * directory.size, (j + 0.5) * directory.size])
    const winners = new Map()
    const shapes = tile.boxes.map((b, n) => {
      const [x, z, dx, dz] = b.slice(8),
        h = b[6] || (b[7] || 4) * 3
      const k = Math.floor(x / 125) + '_' + Math.floor(z / 125)
      const score = h * Math.sqrt(dx * dz)
      if (score > (winners.get(k)?.score ?? -1)) winners.set(k, { n, score })
      return [n, ...b.slice(8)]
    })
    const fixed = new Set([...winners.values()].map((v) => v.n))
    tile.silhouette = []
    const rest = []
    for (const shape of shapes) {
      const b = tile.boxes[shape[0]]
      if (owner === '0_0' || fixed.has(shape[0]) || (b[6] || (b[7] || 4) * 3) >= 60)
        tile.silhouette.push(shape)
      else rest.push(shape)
      b.length = 8
    }
    if (rest.length) part(owner).blocks[key] = rest
  }
  city.trees = city.trees.filter((point) => {
    const key = cell(local(point))
    if (key === '0_0') return true
    part(key).trees.push(point)
    return false
  })
  city.greens = city.greens.filter((p) => {
    const outer = p[0].map(local)
    const key = cell(outer[0])
    if (key === '0_0' || outer.some((pt) => cell(pt) !== key)) return true
    part(key).greens.push(p)
    return false
  })
  // Keep bridges and the principal street grid visible even without a network.
  // Split only between segments, repeating the junction for continuity.
  const roads = []
  for (const r of city.roads) {
    const [hw, width, bridge, path] = r
    if (bridge || /^(motorway|trunk|primary)$/.test(hw)) {
      roads.push(r)
      continue
    }
    let last, line
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i]
      const key = cell(local([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]))
      if (last !== key) {
        line = [a]
        const target = key === '0_0' ? roads : part(key).roads
        target.push([hw, width, bridge, line])
        last = key
      }
      line.push(b)
    }
  }
  city.roads = roads
  const files = new Map(),
    sections = {}
  for (const [key, body] of parts) {
    const bytes = gzipSync(JSON.stringify(body))
    const file = key + '-' + createHash('sha256').update(bytes).digest('hex').slice(0, 16) + '.bin'
    files.set(file, bytes)
    sections[key] = { file, bytes: bytes.length }
  }
  const embedded = offline
    ? Object.fromEntries([...files].map(([k, b]) => [k, b.toString('base64')]))
    : null
  const treeCapacity =
    city.trees.length +
    [...parts.values()]
      .map((p) => p.trees.length)
      .sort((a, b) => b - a)
      .slice(0, 8)
      .reduce((a, b) => a + b, 0)
  const photos = new Map()
  const pictures = ['theatre', 'london', 'wrigley', 'tribune'].map((label, i) => {
    const data = readFileSync(new URL('../src/data/' + label + '.jpg', import.meta.url))
    if (offline) return 'data:image/jpeg;base64,' + data.toString('base64')
    const name =
      'photo-' + i + '-' + createHash('sha256').update(data).digest('hex').slice(0, 16) + '.jpg'
    photos.set(name, data)
    return '/riverglass-overview/' + name
  })
  return { city, directory, index: { sections, size, treeCapacity }, files, embedded, photos, pictures }
}

// IDs already run in OSM order within each cell. Store small differences
// and share street names while keeping all 7 decimal places for searches.
export function compactDirectory(directory) {
  const streets = new Map(),
    tiles = {}
  // Keep coordinate deltas next to other deltas across tile boundaries so
  // the compression dictionary doesn't have to relearn each column 171 times.
  const columns = Array.from({ length: 9 }, () => [])
  for (const [key, { boxes, ...rest }] of Object.entries(directory.tiles)) {
    let id = 0,
      x = 0,
      y = 0
    for (const [ref, name, kind, address, lon, lat, height, floors] of boxes) {
      const n = Number(ref.split('/')[1]) * (ref.startsWith('way/') ? 1 : -1)
      const i = Math.round(lon * 1e7),
        j = Math.round(lat * 1e7)
      const match = /^([1-9]\d{0,7}) (.+)$/.exec(address)
      const street = match ? match[2] : address
      if (!streets.has(street)) streets.set(street, streets.size)
      const row = [
        n - id,
        name,
        kind,
        match ? Number(match[1]) : 0,
        streets.get(street),
        i - x,
        j - y,
        height,
        floors,
      ]
      row.forEach((v, k) => columns[k].push(v))
      id = n
      x = i
      y = j
    }
    tiles[key] = { ...rest, count: boxes.length }
  }
  return { ...directory, tiles, columns, streets: [...streets.keys()] }
}

// Preserve sub-grid clipping intersections verbatim. Only integer 1e-7°
// offsets participate in each ring's running sum.
function packRing(ring) {
  let x = 0,
    y = 0
  return ring.flatMap(([a, b]) => {
    const u = Math.round(a * 1e7),
      v = Math.round(b * 1e7)
    if (u / 1e7 !== a || v / 1e7 !== b) return [a, b]
    const delta = [u - x, v - y]
    x = u
    y = v
    return delta
  })
}
export function packSurfaces(city) {
  const { water, greens, bridges, roads, ...rest } = city
  const surfaces = [water, greens, bridges].map((polys) => polys.map((poly) => poly.map(packRing)))
  // Road paths can use the same lossless coordinate deltas as shorelines.
  const streets = roads.map(([type, width, bridge, path]) => [type, width, bridge, packRing(path)])
  return { ...rest, surfaces, streets }
}

/** @returns {import('vite').Plugin} */
export function overviewPlugin(assets, offline) {
  const replacements = new Map([
    ['chicago', JSON.stringify(packSurfaces(assets.city))],
    ['neighborhoods', JSON.stringify(compactDirectory(assets.directory))],
  ])
  return {
    name: 'riverglass-overview',
    enforce: 'pre',
    load(id) {
      const match = id
        .replaceAll('\\', '/')
        .match(/\/src\/data\/(chicago|neighborhoods)\.json(?:\?.*)?$/)
      if (match) return replacements.get(match[1])
    },
    configureServer(server) {
      server.middlewares.use('/riverglass-overview', (req, res, next) => {
        const name = req.url?.slice(1)
        const image = assets.photos.get(name)
        const bytes = image ?? assets.files.get(name)
        if (!bytes) return next()
        res.setHeader('Content-Type', image ? 'image/jpeg' : 'application/octet-stream')
        res.end(bytes)
      })
    },
    generateBundle() {
      if (!offline)
        for (const [name, source] of [...assets.files, ...assets.photos])
          this.emitFile({ type: 'asset', fileName: 'riverglass-overview/' + name, source })
    },
  }
}
