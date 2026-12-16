import type { Point } from './geo.ts'
import type { Walk } from './walkEngine.ts'

type Link = [from: number, to: number, car: number, bike: number, preference: number, way: number]
type Rule = [via: number, from: number, to: number, mode: number, only: number, uturn: number]
export type Roads = {
  points: number[]
  links: Link[]
  lights: number[]
  rules: Rule[]
  anchors: number[][]
}
type RoadColumns = Omit<Roads, 'links'> & {
  degree: number[]
  target: number[]
  profile: number[]
  way: number[]
  profiles: [number, number, number][]
}
export function expandRoads(data: RoadColumns): Roads {
  const { degree, target, profile, way, profiles, points, ...rest } = data
  const coords = points.slice()
  for (let i = 2; i < coords.length; i++) coords[i] += coords[i - 2]
  const links: Link[] = []
  let id = 0,
    e = 0
  if (
    degree.length * 2 !== coords.length ||
    target.length !== way.length ||
    way.length !== profile.length
  )
    throw Error('Incomplete road graph')
  for (let u = 0; u < degree.length; u++) {
    for (let j = 0; j < degree[u]; j++) {
      id += way[e]
      const [car, bike, cost] = profiles[profile[e]]
      links.push([u, u + target[e], car, bike, cost, id])
      e++
    }
  }
  if (e !== target.length) throw Error('Incomplete road links')
  return { ...rest, points: coords, links }
}

const distance = (a: Point, b: Point) => Math.hypot((a[0] - b[0]) * 83000, (a[1] - b[1]) * 111100)

// Heap entries are incoming directed edges. Two arrivals at one intersection
// can have different legal turns, even when their coordinates are identical.
export function roadRouter(data: Roads) {
  const nodes = data.points.length / 2,
    edges = data.links
  const first = new Uint32Array(nodes + 1)
  const lights = new Uint8Array(nodes)
  for (const id of data.lights) lights[id] = 1
  const rules = new Map<number, Rule[]>()
  for (const rule of data.rules) {
    if (!rules.has(rule[0])) rules.set(rule[0], [])
    rules.get(rule[0])!.push(rule)
  }
  const anchors = data.anchors
  const xs = new Float64Array(nodes),
    ys = new Float64Array(nodes)
  for (let n = 0; n < nodes; n++) {
    xs[n] = data.points[2 * n] / 1e7
    ys[n] = data.points[2 * n + 1] / 1e7
  }
  const point = (id: number): Point => [xs[id], ys[id]]
  // The worker reuses numeric columns across legs. The decoded link
  // tuples can be collected after this pass.
  const src = new Uint32Array(edges.length),
    dest = new Uint32Array(edges.length),
    ways = new Uint32Array(edges.length)
  const lengths = new Float64Array(edges.length),
    drive = new Float64Array(edges.length),
    ride = new Float64Array(edges.length),
    factor = new Float64Array(edges.length)
  const restricted = new Uint8Array(nodes)
  for (const u of rules.keys()) restricted[u] = 1
  for (let e = 0; e < edges.length; e++) {
    const [u, v, car, bike, preference, id] = edges[e]
    src[e] = u
    dest[e] = v
    ways[e] = id
    first[u + 1]++
    const meters = distance(point(u), point(v))
    lengths[e] = meters
    drive[e] = car ? (meters * 3.6) / car + lights[v] * 13 : Infinity
    ride[e] = bike ? (meters * 3.6) / bike + lights[v] * 9 : Infinity
    factor[e] = preference / 10
  }
  for (let i = 1; i <= nodes; i++) first[i] += first[i - 1]
  const best = new Float64Array(edges.length),
    prev = new Int32Array(edges.length)
  // A small reusable binary heap avoids allocating a tuple per relaxation.
  const priorities: number[] = [],
    costs: number[] = [],
    queue: number[] = []
  const estimates = new Float64Array(nodes)
  let size = 0
  function copy(to: number, from: number) {
    priorities[to] = priorities[from]
    costs[to] = costs[from]
    queue[to] = queue[from]
  }
  function push(priority: number, cost: number, edge: number) {
    let i = size++
    while (i > 0) {
      const p = (i - 1) >> 1
      if (priorities[p] <= priority) break
      copy(i, p)
      i = p
    }
    priorities[i] = priority
    costs[i] = cost
    queue[i] = edge
  }
  function pop() {
    if (--size === 0) return
    let i = 0
    while (i * 2 + 1 < size) {
      let j = i * 2 + 1
      if (j + 1 < size && priorities[j + 1] < priorities[j]) j++
      if (priorities[j] >= priorities[size]) break
      copy(i, j)
      i = j
    }
    copy(i, size)
  }
  function route(a: number, b: number, mode: 'drive' | 'bike'): Walk | undefined {
    const bike = mode === 'bike',
      seconds = bike ? ride : drive
    const ids = anchors[bike ? 1 : 0],
      start = ids[a],
      end = ids[b]
    if (start == null || end == null || start < 0 || end < 0 || start === end) return
    const finish = point(end)
    estimates.fill(-1)
    best.fill(Infinity)
    size = 0
    push(0, 0, -1)
    while (size) {
      const cost = costs[0],
        via = queue[0]
      pop()
      if (via >= 0 && best[via] !== cost) continue
      const u = via < 0 ? start : dest[via]
      if (u === end) {
        let meters = 0,
          time = 0
        const points: Point[] = [finish]
        for (let e = via; e >= 0; e = prev[e]) {
          meters += lengths[e]
          time += seconds[e]
          points.push(point(src[e]))
        }
        const allowance = bike ? 2 : 7
        const moving = Math.max(1, Math.ceil(time / 60))
        return {
          mode,
          points: points.reverse(),
          meters: Math.round(meters),
          minutes: moving + allowance,
          detail:
            moving +
            ' min ' +
            (bike ? 'riding + 2 min to unlock and park' : 'driving + 7 min for parking and walking'),
        }
      }
      for (let e = first[u]; e < first[u + 1]; e++) {
        const v = dest[e]
        if (seconds[e] === Infinity) continue
        if (via >= 0) {
          if (src[via] === v) continue
          if (
            restricted[u] &&
            rules
              .get(u)
              ?.some(
                ([, from, to, m, only, uturn]) =>
                  m === (bike ? 2 : 1) &&
                  from === ways[via] &&
                  !uturn &&
                  (only ? to !== ways[e] : to === ways[e]),
              )
          )
            continue
        }
        // Prefer cycle tracks without displaying the preference penalty as time.
        const next = cost + seconds[e] * (bike ? factor[e] : 1)
        if (next >= best[e]) continue
        best[e] = next
        prev[e] = via
        if (estimates[v] < 0)
          estimates[v] =
            (Math.hypot((xs[v] - finish[0]) * 83000, (ys[v] - finish[1]) * 111100) * 3.6) /
            (bike ? 20 : 44)
        push(next + estimates[v], next, e)
      }
    }
  }
  return route
}
