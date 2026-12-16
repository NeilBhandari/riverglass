import data from './data/streets.json' with { type: 'json' }
import type { Point } from './geo.ts'

// The legacy downtown table is still preferred for pairs it covers. New trips
// use a directed network whose size grows with mapped streets, not place pairs.
const anchors = new Map(Object.entries(data.anchors))
export const streetIds = [...anchors.keys()]
const nodeCount = data.points.length / 2
const edgeCount = data.links.length / 3
const xy = (i: number): Point => [data.points[2 * i] / 1e7, data.points[2 * i + 1] / 1e7]
const distance = (i: number, j: number) =>
  Math.hypot(
    (data.points[i * 2] - data.points[j * 2]) * 0.0083,
    (data.points[i * 2 + 1] - data.points[j * 2 + 1]) * 0.01111,
  )

function graph() {
  const first = new Uint32Array(nodeCount + 1)
  const weights = new Float64Array(edgeCount)
  const signals = new Set(data.signals)
  for (let e = 0; e < edgeCount; e++) {
    const i = data.links[3 * e],
      j = data.links[3 * e + 1]
    first[i + 1]++
    weights[e] = (distance(i, j) * data.links[3 * e + 2]) / 100 + (signals.has(j) ? 12 : 0)
  }
  for (let i = 1; i <= nodeCount; i++) first[i] += first[i - 1]
  // Sorted outgoing edges and a reusable binary heap keep searches allocation-light.
  const best = new Float64Array(nodeCount),
    prev = new Int32Array(nodeCount)
  const heap = new Int32Array(edgeCount + 1),
    scores = new Float64Array(edgeCount + 1)
  let size = 0
  function push(id: number, value: number) {
    let k = ++size
    while (k > 1 && scores[k >> 1] > value) {
      heap[k] = heap[k >> 1]
      scores[k] = scores[k >> 1]
      k >>= 1
    }
    heap[k] = id
    scores[k] = value
  }
  function pop() {
    const top = heap[1],
      last = heap[size],
      score = scores[size--]
    let k = 1
    while (2 * k <= size) {
      let child = k * 2
      if (child < size && scores[child + 1] < scores[child]) child++
      if (scores[child] >= score) break
      heap[k] = heap[child]
      scores[k] = scores[child]
      k = child
    }
    heap[k] = last
    scores[k] = score
    return top
  }
  return (start: number, end: number) => {
    if (start === end) return { minutes: 0, meters: 0, points: [] as Point[] }
    best.fill(Infinity)
    prev.fill(-1)
    size = 0
    best[start] = 0
    push(start, distance(start, end))
    while (size) {
      const score = scores[1],
        i = pop()
      if (score > best[i] + distance(i, end)) continue
      if (i === end) break
      for (let e = first[i]; e < first[i + 1]; e++) {
        const j = data.links[3 * e + 1],
          cost = best[i] + weights[e]
        if (cost >= best[j]) continue
        best[j] = cost
        prev[j] = i
        push(j, cost + distance(j, end))
      }
    }
    if (prev[end] < 0) return
    let meters = 0,
      seconds = 0
    const points: Point[] = [xy(end)]
    for (let i = end; i !== start; i = prev[i]) {
      const j = prev[i],
        length = distance(j, i)
      meters += length
      let stairs = false
      for (let e = first[j]; e < first[j + 1]; e++)
        if (data.links[e * 3 + 1] === i) stairs = data.links[e * 3 + 2] === 165
      seconds += length / (stairs ? 0.8 : 1.32) + (signals.has(i) ? 9 : 0)
      points.push(xy(j))
    }
    return { minutes: Math.ceil(seconds / 60), meters: Math.round(meters), points: points.reverse() }
  }
}

let find: ReturnType<typeof graph> | undefined
const cache = new Map<number, ReturnType<ReturnType<typeof graph>>>()
export function streetLeg(from: string, to: string) {
  const start = anchors.get(from),
    end = anchors.get(to)
  if (start === undefined || end === undefined) return
  const key = start * nodeCount + end
  if (cache.has(key)) return cache.get(key)
  find ??= graph()
  const leg = find(start, end)
  if (cache.size >= 128) cache.delete(cache.keys().next().value!)
  cache.set(key, leg)
  return leg
}
