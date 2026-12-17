import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { city, local } from './district.ts'
import { extent } from './geo.ts'

// Decorative relief follows the mapped tower footprints. Keep the small
// details in one static batch and share a single clock texture on four faces.
export const wrigley = 'relation/17460539'
export const tribune = 'way/150407241'
const volume = city.buildings.find((b) => b.id === wrigley)?.parts.find((p) => p.height === 133.5)
const gothic = city.buildings.find((b) => b.id === tribune)?.parts[0]
export const detailedRoofs = !!(volume && gothic)
export function landmarks(scene: T.Scene) {
  // A refreshed map may change a footprint or ID. Keep the mapped towers
  // intact until the custom roof details have been aligned with it.
  if (!volume || !gothic) return { light() {}, dispose() {} }
  const masonry: T.BufferGeometry[] = [],
    dialFaces: T.BufferGeometry[] = []
  function piece(geo: T.BufferGeometry, color: string, x: number, y: number, z: number, angle = 0) {
    const c = new T.Color(color)
    const paint = new Float32Array(geo.attributes.position.count * 3)
    for (let i = 0; i < paint.length; i += 3) c.toArray(paint, i)
    geo.setAttribute('color', new T.BufferAttribute(paint, 3))
    masonry.push(geo.rotateY(angle).translate(x, y, z))
  }
  const stone = '#f2e4cd',
    limestone = '#dcc3a2',
    trim = '#b09a7a'
  const corners = volume.rings[0][0].slice(0, 4).map(local)
  const x = corners.reduce((s, p) => s + p[0], 0) / 4,
    z = corners.reduce((s, p) => s + p[1], 0) / 4
  const angle = -Math.atan2(corners[1][1] - corners[0][1], corners[1][0] - corners[0][0])
  for (const [level, width, h] of [
    [96, 13.5, 1.3],
    [99, 13, 0.5],
    [110, 13.2, 0.8],
    [112, 13.8, 1.1],
    [115, 11, 5],
    [119, 9, 4],
    [121.5, 10, 0.8],
  ]) {
    piece(new T.BoxGeometry(width, h, width), h > 1 ? stone : limestone, x, level, z, angle)
  }
  piece(new T.CylinderGeometry(3, 5.6, 4, 8), stone, x, 124, z, angle)
  piece(new T.CylinderGeometry(1.9, 2.9, 3.4, 10), limestone, x, 127.7, z)
  piece(new T.ConeGeometry(2, 4, 10), trim, x, 131.4, z)
  for (let i = 0; i < 4; i++) {
    const theta = angle + (i * Math.PI) / 2
    const u = Math.sin(theta),
      v = Math.cos(theta)
    const face = (d: number) => [x + u * d, 104.5, z + v * d] as const
    piece(new T.CylinderGeometry(4.3, 4.3, 1, 40).rotateX(Math.PI / 2), trim, ...face(6.25), theta)
    dialFaces.push(new T.CircleGeometry(3.85, 40).rotateY(theta).translate(...face(6.8)))
    piece(new T.BoxGeometry(0.8, 19, 0.8), stone, x + 6 * (u + v), 105, z + 6 * (v - u), theta)
  }
  const ring = gothic.rings[0][0].map(local)
  const [cx, cz] = local(gothic.anchor)
  piece(new T.CylinderGeometry(10.2, 13.2, 13, 12), limestone, cx, 133.7, cz)
  for (let i = 1; i < ring.length; i++) {
    const [a, b] = ring[i - 1],
      [c, d] = ring[i]
    const n = Math.ceil(Math.hypot(c - a, d - b) / 5)
    for (let j = 0; j < n; j++) {
      const px = a + ((c - a) * j) / n,
        pz = b + ((d - b) * j) / n
      piece(new T.CylinderGeometry(0.76, 1.16, 30, 5), limestone, px, 114, pz)
      piece(new T.ConeGeometry(1.3, 6, 5), stone, px, 132, pz)
      const ray = new T.Vector3(cx - px, 7, cz - pz)
      const brace = new T.BoxGeometry(0.84, ray.length(), 0.84)
      brace.applyQuaternion(
        new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), ray.clone().normalize()),
      )
      piece(brace, stone, (px + cx) / 2, 129, (pz + cz) / 2)
    }
  }
  // Roof bands on the round parking decks and the residential towers.
  for (const b of city.buildings.filter((b) => b.name.startsWith('Marina City '))) {
    const [u, v] = local(b.center)
    for (const y of [12, 45, 55, 167.5]) {
      piece(new T.CylinderGeometry(20.3, 20.3, 1.1, 48), '#d5c9b5', u, y, v)
    }
    // Trace the mapped scallops rather than placing a smooth cylinder
    // around the apartments. All balcony edges share the existing draw call.
    const tower = b.parts.find((p) => p.height === 167.5 && p.base === 55)
    if (!tower || tower.rings[0][0].length !== 129) continue
    const ring = tower.rings[0][0].slice(0, -1).map(local)
    const edges: number[] = [],
      uvs: number[] = [],
      indices: number[] = []
    const compact = window.innerWidth <= 900
    const step = compact ? 2 : 1
    for (let floor = 1; floor < 38; floor += step) {
      const y = 55 + (floor * 112.5) / 38,
        base = edges.length / 3
      for (let j = 0; j < ring.length; j += step) {
        const [a, c] = ring[j],
          dx = a - u,
          dz = c - v
        const i = base + (2 * j) / step,
          k = base + (2 * ((j + step) % ring.length)) / step
        edges.push(dx * 1.037, y, dz * 1.037, dx * 1.037, y + (compact ? 0.65 : 0.4), dz * 1.037)
        uvs.push(0, 0, 0, 1)
        indices.push(i, i + 1, k, k, i + 1, k + 1)
      }
    }
    const balconies = new T.BufferGeometry()
    balconies.setAttribute('position', new T.Float32BufferAttribute(edges, 3))
    balconies.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
    balconies.setIndex(indices)
    balconies.computeVertexNormals()
    piece(balconies, '#f6e3c2', u, 0, v)
  }
  // Keep the riverside lantern and Aon's vertical facade in the same batch
  // as the other roof details. Derive alignment from the local footprint.
  const london = city.buildings.find((b) => b.id === 'way/147399567')
  if (london?.height === 97 && !london.parts.length) {
    const [a, b] = local(london.anchor)
    for (const [h, r, k] of [
      [97.5, 8.3, 1.1],
      [98.6, 7.4, 1.1],
      [105.8, 7.4, 1],
      [106.7, 6.7, 0.9],
    ]) {
      piece(new T.CylinderGeometry(r, r, k, 24), limestone, a, h, b)
    }
    for (let i = 0; i < 12; i++) {
      const t = (i * Math.PI) / 6
      piece(
        new T.CylinderGeometry(0.39, 0.51, 6.5, 7),
        stone,
        a + 6 * Math.sin(t),
        102.2,
        b + 6 * Math.cos(t),
      )
    }
    piece(
      new T.SphereGeometry(6.4, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.62, 1),
      '#739793',
      a,
      107,
      b,
    )
    piece(new T.ConeGeometry(0.8, 3, 8), trim, a, 112, b)
  }
  const aon = city.buildings.find((b) => b.id === 'way/64388609')?.parts[0]
  if (aon?.height === 346 && aon.rings[0][0].length === 6) {
    const corners = aon.rings[0][0].map(local)
    for (const [start, stop] of [
      [0, 1],
      [1, 3],
      [3, 4],
      [4, 0],
    ]) {
      const [x, z] = corners[start],
        dx = corners[stop][0] - x,
        dz = corners[stop][1] - z
      const turn = -Math.atan2(dz, dx)
      for (let i = 0; i < 10; i++) {
        const f = (i + 0.5) / 10
        piece(new T.BoxGeometry(0.86, 337, 1.18), '#e2e6e7', x + dx * f, 177, z + dz * f, turn)
      }
      piece(
        new T.BoxGeometry(Math.hypot(dx, dz), 1.8, 1.5),
        '#c3ced2',
        x + dx / 2,
        345.6,
        z + dz / 2,
        turn,
      )
    }
  }
  const relief = new T.Mesh(
    mergeGeometries(masonry)!,
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }),
  )
  relief.castShadow = relief.receiveShadow = true
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 192
  const ctx = canvas.getContext('2d')!
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  const dial = new T.Mesh(mergeGeometries(dialFaces)!, new T.MeshBasicMaterial({ map: texture }))
  scene.add(relief, dial)
  let minute = -1
  function setTime(hour: number) {
    const next = Math.round(hour * 60)
    if (minute === next) return
    minute = next
    ctx.setTransform(1, 0, 0, 1, 96, 96)
    ctx.fillStyle = '#ffedbf'
    ctx.fillRect(-96, -96, 192, 192)
    ctx.fillStyle = '#28344b'
    for (let i = 0; i < 12; i++) {
      ctx.rotate(Math.PI / 6)
      ctx.fillRect(-3, -88, 6, 16)
    }
    for (const [period, length] of [
      [720, 46],
      [60, 68],
    ]) {
      ctx.save()
      ctx.rotate((2 * Math.PI * minute) / period)
      ctx.fillRect(-4, -length, 8, length + 9)
      ctx.restore()
    }
    texture.needsUpdate = true
  }
  const lights: number[] = []
  for (const b of city.buildings)
    for (const v of b.parts) {
      const { top } = extent(b, v)
      if (top >= 410) {
        const [u, w] = local(v.anchor)
        lights.push(u, top + 0.5, w)
      }
    }
  const glow = new T.PointsMaterial({
    color: 0xff7053,
    size: 3.5,
    sizeAttenuation: false,
    transparent: true,
  })
  const points = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(lights, 3))
  scene.add(new T.Points(points, glow))
  return {
    light(hour: number, night: number, gold: number) {
      setTime(hour)
      glow.visible = night > 0.1
      glow.opacity = night * 0.86
      relief.material.emissive.setRGB(0.28, 0.135, 0.042).multiplyScalar(night + gold * 0.32)
      dial.material.color.setRGB(1, 0.99 - 0.07 * gold, 0.98 - 0.16 * night)
    },
    dispose: () => texture.dispose(),
  }
}
