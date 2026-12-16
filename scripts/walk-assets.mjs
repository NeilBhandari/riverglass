import { partition } from './corridors.mjs'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'

// Encode the sorted road graph by column. Repeated speeds and adjacent node
// numbers compress well, and all coordinates remain exact at 1e-7 degrees.
export function compactRoads({ points, links, ...rest }) {
  const degree = Array(points.length / 2).fill(0),
    target = [],
    profile = [],
    way = [],
    profiles = []
  const keys = new Map()
  let last = 0
  for (const [u, v, car, bike, cost, id] of links) {
    const key = [car, bike, cost].join('/')
    if (!keys.has(key)) keys.set(key, profiles.push([car, bike, cost]) - 1)
    degree[u]++
    target.push(v - u)
    profile.push(keys.get(key))
    way.push(id - last)
    last = id
  }
  return {
    ...rest,
    degree,
    target,
    profile,
    way,
    profiles,
    points: points.map((v, i) => v - (points[i - 2] ?? 0)),
  }
}

// Keep downtown table rows together in small origin groups. For the wider
// graph, a node has exactly one owner, even on the seam between cells.
export function walkAssets(offline = false, withModes = false) {
  const data = (name) =>
    JSON.parse(readFileSync(new URL('../src/data/' + name + '.json', import.meta.url), 'utf8'))
  const streets = data('streets'),
    table = data('pedestrian'),
    city = data('chicago')
  if (streets.sha256 !== city.sha256 || table.sha256 !== city.coreSha256)
    throw Error('Mismatched walking data')
  const files = new Map()
  function emit(name, value) {
    const bytes = gzipSync(JSON.stringify(value), { level: 6 })
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16)
    const key = name + '-' + hash + '.bin'
    files.set(key, bytes)
    return key
  }
  const groupSize = 8,
    rows = []
  for (let i = 0; i < table.rows.length; i += groupSize)
    rows.push(emit('origins-' + i, table.rows.slice(i, i + groupSize)))
  const { points, links } = streets
  const routes = data('corridors')
  const graphHash = createHash('sha256')
    .update(readFileSync(new URL('../src/data/streets.json', import.meta.url)))
    .digest('hex')
  const { keys, owner: owners } = partition(points, city.origin)
  if (routes.hash !== graphHash || JSON.stringify(routes.keys) !== JSON.stringify(keys))
    throw Error('Rebuild pedestrian corridors with npm run prepare:corridors')
  let seam = 0
  const bins = new Map()
  const nodeIds = new Uint32Array(points.length / 2)
  for (let i = 0; i < nodeIds.length; i++) {
    const key = keys[owners[i]]
    if (!bins.has(key))
      bins.set(key, { id: bins.size, points: [], links: [], signals: [], border: new Set(), flags: [] })
    const bin = bins.get(key),
      local = bin.points.length / 2
    if (local >= 65536 || bin.id >= 65536) throw Error('Walking section exceeds node address space')
    nodeIds[i] = bin.id * 65536 + local
    bin.points.push(points[i * 2], points[i * 2 + 1])
  }
  const blocks = Array.from(bins.values())
  const owner = (i) => blocks[nodeIds[i] >>> 16]
  for (const i of streets.signals) owner(i).signals.push(nodeIds[i] & 65535)
  for (let k = 0; k < links.length; k += 3) {
    const i = links[k],
      j = links[k + 1],
      b = owner(i)
    b.links.push(nodeIds[i] & 65535, nodeIds[j], links[k + 2])
    if (b !== owner(j)) {
      b.border.add(j)
      b.flags.push([b.links.length / 3 - 1, routes.flags[seam++]])
    }
  }
  const lights = new Set(streets.signals)
  const cells = []
  for (const [key, b] of bins) {
    // A copy of each outbound node's coordinates lets A* evaluate the
    // crossing without requesting the adjacent file just to price one edge.
    const border = [...b.border].flatMap((i) => [
      nodeIds[i],
      points[2 * i],
      points[2 * i + 1],
      +lights.has(i),
    ])
    const degree = Array(b.points.length / 2).fill(0),
      targets = [],
      costs = []
    for (let i = 0; i < b.links.length; i += 3) {
      const u = b.links[i]
      degree[u]++
      targets.push(b.links[i + 1] - b.id * 65536 - u)
      costs.push(b.links[i + 2])
    }
    const xy = b.points.map((x, i) => x - (b.points[i - 2] ?? 0))
    cells.push(
      emit('streets-' + key, { xy, degree, targets, costs, signals: b.signals, border, flags: b.flags }),
    )
  }
  if (seam !== routes.flags.length) throw Error('Missing crossing data')
  const anchors = Object.fromEntries(Object.entries(streets.anchors).map(([id, i]) => [id, nodeIds[i]]))
  let modes
  if (withModes) {
    const roads = data('roads'),
      rail = data('rail')
    if (roads.sha256 !== city.sha256 || rail.sha256 !== city.sha256)
      throw Error('Mismatched transport data')
    const anchorHash = createHash('sha256').update(Object.keys(anchors).join('\n')).digest('hex')
    if (roads.anchorHash !== anchorHash || rail.anchorHash !== anchorHash)
      throw Error('Rebuild transport data for these walking anchors')
    rail.nodes = rail.nodes.map((i) => nodeIds[i])
    modes = { roads: emit('roads-0', compactRoads(roads)), rail: emit('rail-0', rail) }
  }
  const index = {
    modes,
    // Nearest cells first for bounded read-ahead, including across rivers.
    corridors: routes.allowed.map((row, source) => {
      const [x, y] = keys[source].split('_').map(Number)
      const radii = keys.map((k) => {
        const [i, j] = k.split('_').map(Number)
        return Math.hypot(i - x, j - y)
      })
      return row.map((list) => list.sort((a, b) => radii[a] - radii[b]))
    }),
    cells,
    rows,
    groupSize,
    anchors,
    ids: table.ids,
    sha256: streets.sha256,
    coreSha256: table.sha256,
  }
  const embedded = offline
    ? Object.fromEntries([...files].map(([name, bytes]) => [name, bytes.toString('base64')]))
    : null
  return { files, index, embedded }
}

export function walkPlugin(assets, offline) {
  return {
    name: 'riverglass-walk-files',
    configureServer(server) {
      server.middlewares.use('/riverglass-walk', (req, res, next) => {
        const file = assets.files.get(req.url?.slice(1))
        if (!file) return next()
        res.setHeader('Content-Type', 'application/octet-stream')
        res.end(file)
      })
    },
    generateBundle() {
      if (!offline)
        for (const [name, source] of assets.files) {
          this.emitFile({ type: 'asset', fileName: 'riverglass-walk/' + name, source })
        }
    },
  }
}
