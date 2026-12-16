// Offline only. For each destination section, run reverse Dijkstra from
// each possible entry. Any shortest path to an interior destination has
// a shortest prefix to its last entry (even when a path re-enters).
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
export function partition(points, origin, size = 1200) {
  const keys = new Map()
  const owner = Uint32Array.from({ length: points.length / 2 }, (_, i) => {
    const x = Math.floor(((points[2 * i] / 1e7 - origin[0]) * 83000) / size + 0.5)
    const z = Math.floor(((origin[1] - points[2 * i + 1] / 1e7) * 111100) / size + 0.5)
    const key = x + '_' + z
    if (!keys.has(key)) keys.set(key, keys.size)
    return keys.get(key)
  })
  return { owner, keys: [...keys.keys()] }
}

export function corridors(data, origin) {
  const { points, links, signals } = data
  const { owner, keys } = partition(points, origin)
  const n = owner.length,
    m = links.length / 3,
    count = keys.length
  const cost = new Float64Array(m),
    first = new Uint32Array(n + 1)
  const lights = new Set(signals),
    entries = new Set(),
    seams = []
  for (let e = 0; e < m; e++) {
    const u = links[3 * e],
      v = links[3 * e + 1]
    if (e && u < links[3 * e - 3]) throw Error('Street links must be sorted by origin')
    first[v + 1]++
    cost[e] =
      (Math.hypot(
        (points[2 * u] - points[2 * v]) * 0.0083,
        (points[2 * u + 1] - points[2 * v + 1]) * 0.01111,
      ) *
        links[3 * e + 2]) /
        100 +
      (lights.has(v) ? 12 : 0)
    if (owner[u] !== owner[v]) {
      entries.add(v)
      seams.push(e)
    }
  }
  for (let i = 1; i <= n; i++) first[i] += first[i - 1]
  const out = new Uint32Array(n + 1)
  for (let e = 0; e < m; e++) out[links[3 * e] + 1]++
  for (let i = 1; i <= n; i++) out[i] += out[i - 1]
  const cursor = first.slice(),
    from = new Uint32Array(m),
    weights = new Float64Array(m)
  for (let e = 0; e < m; e++) {
    const k = cursor[links[3 * e + 1]]++
    from[k] = links[3 * e]
    weights[k] = cost[e]
  }
  const dist = new Float64Array(n),
    heap = new Uint32Array(m + 1),
    score = new Float64Array(m + 1)
  const flags = seams.map(() => new Set())
  const allowed = Array.from({ length: count }, (_, a) =>
    Array.from({ length: count }, (_, b) => new Set([a, b])),
  )
  // Traverse shortest suffixes from each possible first exit. Keep
  // every tie, including zero-length cycles, with a per-search visit stamp.
  const seen = new Uint32Array(n),
    stack = new Uint32Array(n)
  let serial = 0
  for (const target of entries) {
    const b = owner[target]
    dist.fill(Infinity)
    dist[target] = 0
    heap[1] = target
    score[1] = 0
    let size = 1
    while (size) {
      const i = heap[1],
        value = score[1],
        last = heap[size],
        tail = score[size--]
      let k = 1
      while (k * 2 <= size) {
        let c = k * 2
        if (c < size && score[c + 1] < score[c]) c++
        if (score[c] >= tail) break
        score[k] = score[c]
        heap[k] = heap[c]
        k = c
      }
      heap[k] = last
      score[k] = tail
      if (value > dist[i]) continue
      for (let p = first[i]; p < first[i + 1]; p++) {
        const j = from[p],
          next = value + weights[p]
        if (next >= dist[j]) continue
        dist[j] = next
        let r = ++size
        while (r > 1 && score[r >> 1] > next) {
          score[r] = score[r >> 1]
          heap[r] = heap[r >> 1]
          r >>= 1
        }
        heap[r] = j
        score[r] = next
      }
    }
    // A seam can be crossed on the way to this entry only when it is
    // tight. Follow all such suffixes from each possible first exit.
    const starts = Array.from({ length: count }, () => [])
    for (let j = 0; j < seams.length; j++) {
      const e = seams[j],
        u = links[3 * e],
        v = links[3 * e + 1]
      if (!Number.isFinite(dist[u]) || cost[e] + dist[v] > dist[u] + 1e-6) continue
      flags[j].add(b)
      starts[owner[u]].push(v)
    }
    for (let a = 0; a < count; a++) {
      if (!starts[a].length) continue
      const mask = allowed[a][b]
      serial++
      let size = 0
      for (const v of starts[a])
        if (seen[v] !== serial) {
          seen[v] = serial
          stack[size++] = v
        }
      while (size) {
        const u = stack[--size]
        if (owner[u] !== b) mask.add(owner[u])
        for (let k = out[u]; k < out[u + 1]; k++) {
          const v = links[3 * k + 1]
          if (seen[v] === serial || cost[k] + dist[v] > dist[u] + 1e-6) continue
          seen[v] = serial
          stack[size++] = v
        }
      }
    }
  }
  return {
    keys,
    allowed: allowed.map((row) => row.map((set) => [...set].sort((a, b) => a - b))),
    flags: flags.map((set) => [...set].sort((a, b) => a - b)),
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = (name) => new URL('../src/data/' + name + '.json', import.meta.url)
  const input = readFileSync(path('streets'))
  const { origin } = JSON.parse(readFileSync(path('chicago')))
  const result = corridors(JSON.parse(input), origin)
  const file = { hash: createHash('sha256').update(input).digest('hex'), ...result }
  writeFileSync(path('corridors'), JSON.stringify(file))
  console.log(result.keys.length, 'sections', result.flags.length, 'directed crossings')
}
