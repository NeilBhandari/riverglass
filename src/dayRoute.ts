import * as T from 'three'
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { local } from './district.ts'
import type { Jump, RouteLeg } from './routeTrack.ts'
import type { Point } from './geo.ts'

export type TripLayer = {
  ids: string[]
  order: (string | undefined)[]
  paths: Point[][]
  color: string
  track?: RouteLeg[]
  jump?: (spot: Jump) => void
}
export function dayRoute(scene: T.Scene) {
  const group = new T.Group()
  scene.add(group)
  const geometry = new LineSegmentsGeometry()
  const materials = [false, true].flatMap((hidden) =>
    [true, false].map((outline) => {
      const mat = new LineMaterial({
        linewidth: outline ? 8 : 4.5,
        color: 0xffffff,
        transparent: true,
        depthWrite: false,
        depthFunc: hidden ? T.GreaterDepth : T.LessEqualDepth,
        dashed: hidden,
        dashSize: 8,
        gapSize: 5,
        opacity: hidden ? 0.78 : 1,
      })
      const line = new LineSegments2(geometry, mat)
      line.renderOrder = 50 + group.children.length
      group.add(line)
      return mat
    }),
  )
  const cursor = new T.Group()
  for (const [i, r] of [1, 0.73, 0.3].entries()) {
    const circle = new T.Mesh(
      new T.SphereGeometry(r, 20, 12),
      new T.MeshBasicMaterial({
        color: i === 1 ? 0x1658ed : 0xffffff,
        depthTest: false,
        depthWrite: false,
        transparent: true,
      }),
    )
    circle.renderOrder = 60 + i
    cursor.add(circle)
  }
  cursor.visible = false
  group.add(cursor)
  let current: TripLayer | undefined
  group.visible = false
  function update(layer?: TripLayer) {
    group.visible = !!layer?.paths.length
    if (!layer || current === layer) return
    if (current?.paths === layer.paths && current.color === layer.color) {
      current = layer
      return
    }
    current = layer
    if (!group.visible) return
    // Independent segments avoid drawing through buildings across missing or unverified legs.
    const segments: number[] = []
    for (const path of layer.paths) {
      const line = path.map(local)
      for (let i = 1; i < line.length; i++) {
        segments.push(line[i - 1][0], 3, line[i - 1][1], line[i][0], 3, line[i][1])
      }
    }
    geometry.dispose()
    geometry.setPositions(segments)
    for (const [i, line] of group.children.slice(0, materials.length).entries()) {
      if (i % 2) materials[i].color.set(layer.color)
      ;(line as LineSegments2).computeLineDistances()
    }
  }
  return { group, update, cursor }
}
