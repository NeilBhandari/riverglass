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
  const point = (id: number): Point => [data.points[id * 2] / 1e7, data.points[id * 2 + 1] / 1e7]
  const lengths = Float64Array.from(edges, ([u, v]) => {
    first[u + 1]++
    return distance(point(u), point(v))
  })
  for (let i = 1; i <= nodes; i++) first[i] += first[i - 1]
  const best = new Float64Array(edges.length),
    prev = new Int32Array(edges.length)
  function route(a: number, b: number, mode: 'drive' | 'bike'): Walk | undefined {
    const bike = mode === 'bike',
      speed = bike ? 3 : 2
    const ids = data.anchors[bike ? 1 : 0],
      start = ids[a],
      end = ids[b]
    if (start == null || end == null || start < 0 || end < 0 || start === end) return
    const finish = point(end)
    const queue: [number, number, number][] = []
    function push(item: [number, number, number]) {
      let i = queue.length
      queue.push(item)
      while (i > 0) {
        const p = (i - 1) >> 1
        if (queue[p][0] <= item[0]) break
        queue[i] = queue[p]
        i = p
      }
      queue[i] = item
    }
    function pop() {
      const head = queue[0],
        last = queue.pop()!
      if (queue.length) {
        let i = 0
        while (2 * i + 1 < queue.length) {
          let k = i * 2 + 1
          if (k + 1 < queue.length && queue[k + 1][0] < queue[k][0]) k++
          if (queue[k][0] >= last[0]) break
          queue[i] = queue[k]
          i = k
        }
        queue[i] = last
      }
      return head
    }
    const seconds = (e: number) =>
      (lengths[e] * 3.6) / edges[e][speed] + lights[edges[e][1]] * (bike ? 9 : 13)
    best.fill(Infinity)
    push([0, 0, -1])
    while (queue.length) {
      const [, cost, via] = pop()
      if (via >= 0 && best[via] !== cost) continue
      const u = via < 0 ? start : edges[via][1]
      if (u === end) {
        let meters = 0,
          time = 0
        const points: Point[] = [finish]
        for (let e = via; e >= 0; e = prev[e]) {
          meters += lengths[e]
          time += seconds(e)
          points.push(point(edges[e][0]))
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
        const edge = edges[e],
          v = edge[1]
        if (!edge[speed]) continue
        if (via >= 0) {
          const incoming = edges[via]
          if (incoming[0] === v) continue
          if (
            rules
              .get(u)
              ?.some(
                ([, from, to, m, only, uturn]) =>
                  m === (bike ? 2 : 1) &&
                  from === incoming[5] &&
                  !uturn &&
                  (only ? to !== edge[5] : to === edge[5]),
              )
          )
            continue
        }
        // Prefer cycle tracks without displaying the preference penalty as time.
        const next = cost + seconds(e) * (bike ? edge[4] / 10 : 1)
        if (next >= best[e]) continue
        best[e] = next
        prev[e] = via
        push([next + (distance(point(v), finish) * 3.6) / (bike ? 20 : 44), next, e])
      }
    }
  }
  return route
}
