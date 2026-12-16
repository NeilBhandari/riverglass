import * as T from 'three'
import { Line2 } from 'three/addons/lines/Line2.js'
import { LineGeometry } from 'three/addons/lines/LineGeometry.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import walk from './data/walk.json' with { type: 'json' }
import { local } from './district.ts'
import type { Point } from './geo.ts'

export { walk }
const xyz = (p: number[]) => {
  const [x, z] = local(p as Point)
  return new T.Vector3(x, 3, z)
}
const lines = walk.legs.map((leg) => leg.points.map(xyz))
const paths = lines.map((line) => {
  const curve = new T.CurvePath<T.Vector3>()
  for (let i = 1; i < line.length; i++) curve.add(new T.LineCurve3(line[i - 1], line[i]))
  return curve
})
export const times = [0, 8.4, 14.4, 19.7]
export const duration = 22
export function atTime(t: number) {
  const i = times.reduce((best, time, k) => (time <= t ? k : best), 0)
  const dt = t - times[i],
    travel = Math.max(0, dt - 1.65)
  const p = i === 3 ? 1 : Math.min(1, travel / (times[i + 1] - times[i] - 1.65))
  const loc = paths[Math.min(i, 2)].getPoint(p * p * (3 - 2 * p))
  return { loc, i, p }
}
export function pathModel(scene: T.Scene) {
  const group = new T.Group()
  scene.add(group)
  const geometry = new LineGeometry().setPositions(lines.flat().flatMap((v) => v.toArray()))
  // Real street position with a lighter dashed tracing where towers occlude the sidewalk.
  function layer(color: number, width: number, opacity: number, hidden: boolean, order: number) {
    const mat = new LineMaterial({
      color,
      linewidth: width,
      transparent: true,
      opacity,
      depthWrite: false,
      depthFunc: hidden ? T.GreaterDepth : T.LessEqualDepth,
      dashed: hidden,
      dashSize: 7,
      gapSize: 4,
    })
    const line = new Line2(geometry, mat)
    line.computeLineDistances()
    line.renderOrder = order
    group.add(line)
  }
  layer(0xffffff, 8, 0.96, false, 40)
  layer(0x155cff, 4.7, 1, false, 41)
  layer(0xffffff, 6, 0.78, true, 42)
  layer(0x155cff, 3.7, 0.91, true, 43)
  const tracker = new T.Group()
  for (const [r, color] of [
    [1, 0xffffff],
    [0.68, 0x145bff],
  ]) {
    const dot = new T.Mesh(
      new T.SphereGeometry(r, 24, 14),
      new T.MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true }),
    )
    dot.renderOrder = r === 1 ? 44 : 45
    tracker.add(dot)
  }
  tracker.visible = false
  group.add(tracker)
  return { group, tracker }
}
