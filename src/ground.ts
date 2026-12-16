import { citywide } from './cityData.ts'
import * as T from 'three'
import { ROAD_WIDTH_BY_CLASS } from './upstream/surfaces.js'
import { riverReflection } from './river.ts'
import { city, local } from './district.ts'
import { overviewIndex, type Section } from './overview.ts'
import type { City, Point, Polygon } from './geo.ts'

// The same tessellator makes the fixed background and incremental sections.
// Yield between short batches so a jump can cancel work before a GPU upload.
function* geometry(data: Pick<City, 'roads' | 'greens'> & Partial<Pick<City, 'bridges' | 'water'>>) {
  // One indexed surface per material. Triangulate directly in map space so
  // thousands of park outlines don't need individual geometry objects.
  const land = new Map<string, T.BufferGeometry>()
  function groundMesh(coords: number[], indices: number[], up: number) {
    const g = new T.BufferGeometry()
    const normals = new Int8Array(coords.length)
    for (let i = 1; i < coords.length; i += 3) normals[i] = up * 127
    g.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
    g.setAttribute('normal', new T.BufferAttribute(normals, 3, true))
    g.setIndex(indices)
    return g
  }
  function* layer(polys: Polygon[], tint: string, y: number) {
    const coords: number[] = [],
      indices: number[] = []
    let done = 0
    for (const p of polys) {
      if (++done % 32 === 0) yield
      const rings = p.map((r) => r.map((point) => new T.Vector2(...local(point))))
      const triangles = T.ShapeUtils.triangulateShape(rings[0], rings.slice(1))
      const base = coords.length / 3
      for (const ring of rings) for (const pt of ring) coords.push(pt.x, y, pt.y)
      for (const [a, b, c] of triangles) indices.push(base + a, base + b, base + c)
    }
    land.set(tint, groundMesh(coords, indices, -1))
  }
  yield* layer(data.greens, '#9cbe82', 0.13)
  if (data.water) yield* layer(data.water, '#249caf', 0.38)
  if (data.bridges) yield* layer(data.bridges, '#b5ab9d', 0.69)
  const surfaces = ROAD_WIDTH_BY_CLASS as Record<string, number>
  // Batch the road strips directly. Creating a Three.js geometry per strip
  // caused tens of thousands of short-lived objects at district startup.
  const streets = new Map<string, { coords: number[]; indices: number[] }>()
  function strip(start: Point, end: Point, width: number, y: number, color: string) {
    const [a, b] = start,
      [c, d] = end
    const len = Math.hypot(c - a, d - b)
    if (len < 0.02) return
    const dx = ((d - b) * width) / (2 * len),
      dz = ((a - c) * width) / (2 * len)
    if (!streets.has(color)) streets.set(color, { coords: [], indices: [] })
    const { coords, indices } = streets.get(color)!
    const i = coords.length / 3
    coords.push(a - dx, y, b - dz, c - dx, y, d - dz, c + dx, y, d + dz, a + dx, y, b + dz)
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  const lights: number[] = []
  const rail: T.Matrix4[] = []
  let done = 0
  for (const [hw, tagged, bridge, points] of data.roads) {
    if (++done % 96 === 0) yield
    const path = /footway|path|steps|cycleway|pedestrian/.test(hw)
    const width = Math.min(22, tagged || surfaces[hw.replace(/_link$/, '')] || (path ? 2 : 6))
    const line = points.map(local)
    for (let j = 1; j < line.length; j++) {
      const a = line[j - 1],
        b = line[j]
      const y = (bridge ? 0.85 : 0) + (path ? 0.23 : 0.18)
      if (!path) strip(a, b, width + 2.7, y - 0.08, '#d2d0c8')
      strip(a, b, width, y, path ? '#f6f4ed' : bridge ? '#847f79' : '#979fa5')
      if (!path && width >= 6) strip(a, b, 0.17, y + 0.026, '#fff0c9')
      // Stylized pools of light along mapped road edges. No real lamp locations are implied.
      if (!path && width >= 6) {
        const dx = b[0] - a[0],
          dz = b[1] - a[1],
          length = Math.hypot(dx, dz)
        const spacing = bridge ? 14 : 27
        for (let step = spacing / 2; step < length; step += spacing) {
          for (const side of [-1, 1]) {
            const edge = side * (width / 2 + 0.45)
            lights.push(
              a[0] + (dx * step + dz * edge) / length,
              bridge ? 4 : 2.9,
              a[1] + (dz * step - dx * edge) / length,
            )
          }
        }
      }
      if (bridge && !path && width >= 6) {
        const dx = b[0] - a[0],
          dz = b[1] - a[1],
          len = Math.hypot(dx, dz)
        if (len < 0.1) continue
        for (const side of [-1, 1]) {
          const mat = new T.Matrix4()
            .makeRotationY(-Math.atan2(dz, dx))
            .scale(new T.Vector3(len, 1.6, 0.55))
          const off = (side * (width / 2 + 0.5)) / len
          mat.setPosition((a[0] + b[0]) / 2 + dz * off, y + 0.65, (a[1] + b[1]) / 2 - dx * off)
          rail.push(mat)
        }
      }
    }
  }
  const dots = new T.BufferGeometry()
  dots.setAttribute('position', new T.Float32BufferAttribute(lights, 3))
  for (const [color, { coords, indices }] of streets) land.set(color, groundMesh(coords, indices, 1))
  streets.clear()
  return { land, dots, rail }
}

export function terrain(scene: T.Scene) {
  const [w, s, e, n] = city.groundBounds ?? city.bounds
  const [x0, z0] = local([w, s]),
    [x1, z1] = local([e, n])
  // Two horizon-sized triangles lose depth precision at grazing angles and
  // can cover the river during an orbit. Keep the ground in one draw call.
  const ground = citywide
    ? new T.PlaneGeometry(400000, 400000, 64, 64).rotateX(-Math.PI / 2)
    : new T.BoxGeometry(x1 - x0, 14, z0 - z1)
  const base = new T.Mesh(ground, new T.MeshStandardMaterial({ color: '#dce4e5' }))
  base.position.set((x0 + x1) / 2, citywide ? 0 : -7, (z0 + z1) / 2)
  base.receiveShadow = true
  scene.add(base)
  const initial = geometry(city)
  let step = initial.next()
  while (!step.done) step = initial.next()
  const { dots, land, rail } = step.value
  const streetlights = new T.Points(
    dots,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { night: { value: 0 } },
      vertexShader: `
    varying float falloff;
    void main(){
      vec4 eye=modelViewMatrix*vec4(position,1.);
      gl_Position=projectionMatrix*eye;
      gl_PointSize=clamp(6900./max(1.,-eye.z),3.,30.);
      falloff=1.-smoothstep(550.,1160.,-eye.z);
    }`,
      fragmentShader: `
    varying float falloff;
    uniform float night;
    void main(){
      float r=length(gl_PointCoord-.5)*2.;
      float k=exp(-r*5.)+.6*exp(-r*r*180.);
      gl_FragColor=vec4(1.,.63,.24,night*k*falloff);
    }`,
    }),
  )
  streetlights.material.visible = false
  scene.add(streetlights)
  const railing = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.MeshStandardMaterial({ color: '#973f31' }),
    rail.length,
  )
  rail.forEach((m, i) => railing.setMatrixAt(i, m))
  scene.add(railing)
  const water = new T.MeshStandardMaterial({ color: '#249caf', side: T.DoubleSide, roughness: 0.26 })
  const clock = { value: 0 }
  water.onBeforeCompile = (shader) => {
    shader.uniforms.uWave = clock
    shader.vertexShader =
      'varying vec2 surface;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nsurface = position.xz;',
      )
    shader.fragmentShader =
      'varying vec2 surface; uniform float uWave;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      vec2 q=surface + vec2(uWave,0.3*uWave);
      float w=sin(q.y*1.97 + sin(q.x*.7+q.y*.7)*1.1 + sin(q.x*.26+q.y*.91)*1.8);
      float w2=sin(q.y*1.7 - q.x*.11 + sin(q.x*.29-q.y*.42)*1.7);
      diffuseColor.rgb*=.96 + .09*w + .1*w2 + .07*sin(q.x*.17+q.y*.32);
      diffuseColor.rgb+=vec3(.3,.43,.5)*smoothstep(1.75,2.,w+w2);
    `,
      )
  }
  let surface!: T.Mesh
  let river!: ReturnType<typeof riverReflection>
  const lanes: T.MeshStandardMaterial[] = []
  const materials = new Map<string, T.MeshStandardMaterial>()
  for (const [color, g] of land) {
    const isWater = color === '#249caf'
    const m = isWater ? water : new T.MeshStandardMaterial({ color, side: T.DoubleSide })
    materials.set(color, m)
    const mesh = new T.Mesh(g, m)
    if (isWater) {
      surface = mesh
      river = riverReflection(g, clock)
      river.mirror.visible = false
      scene.add(river.mirror)
    } else if (color === '#fff0c9' || color === '#d2d0c8' || color === '#847f79') {
      m.emissive.set(color === '#fff0c9' ? '#ffb657' : color === '#847f79' ? '#d57239' : '#9b633b')
      m.emissiveIntensity = 0
      lanes.push(m)
    }
    mesh.receiveShadow = true
    scene.add(mesh)
  }
  const leaves = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 0),
    new T.MeshStandardMaterial({ flatShading: true }),
    overviewIndex?.treeCapacity ?? city.trees.length,
  )
  const trunks = new T.InstancedMesh(
    new T.CylinderGeometry(0.27, 0.35, 5, 4, 1, true),
    new T.MeshStandardMaterial({ color: '#8d7256' }),
    overviewIndex?.treeCapacity ?? city.trees.length,
  )
  // Reuse two instance buffers as the camera crosses 180 m blocks. The
  // miniature overview uses a sparse canopy, with trunks only at close range.

  const colors = ['#80a549', '#588954', '#73a368', '#96b559'].map((x) => new T.Color(x))
  const mat = new T.Matrix4()
  function canopy(points: Point[]) {
    const trees = points.map(local)
    const grid = new Map<string, number[]>()
    trees.forEach(([x, z], i) => {
      const key = Math.floor(x / 180) + ',' + Math.floor(z / 180)
      if (!grid.has(key)) grid.set(key, [])
      grid.get(key)!.push(i)
    })
    return { trees, grid }
  }
  const canopies = new Map([['0_0', canopy(city.trees)]])
  let last = ''
  function* prepare(data: Section, group: T.Group) {
    const { land, dots } = yield* geometry(data)
    for (const [color, g] of land) {
      let material = materials.get(color)
      if (!material) {
        material = new T.MeshStandardMaterial({ color, side: T.DoubleSide })
        materials.set(color, material)
      }
      const mesh = new T.Mesh(g, material)
      mesh.receiveShadow = true
      group.add(mesh)
    }
    group.add(new T.Points(dots, streetlights.material))
    const localTrees = canopy(data.trees)
    return {
      show() {
        canopies.set(data.key, localTrees)
        last = ''
      },
      dispose() {
        canopies.delete(data.key)
        last = ''
      },
    }
  }
  function populate([x, z]: Point, range: number) {
    const wide = range >= 1100
    const ix = Math.floor(x / 180),
      iz = Math.floor(z / 180)
    const radius = Math.max(2, Math.ceil(range / 180))
    const key = wide ? 'wide' : ix + ',' + iz + ',' + radius
    if (key === last) return
    last = key
    let count = 0
    for (const { trees, grid } of canopies.values()) {
      const plant = (i: number) => {
        const [x, z] = trees[i],
          r = 2.2 + 1.5 * Math.sin(i * 17) ** 2
        leaves.setMatrixAt(count, mat.makeScale(r, 1.2 * r, r).setPosition(x, 4 + r * 0.55, z))
        leaves.setColorAt(count, colors[i % 4])
        if (!wide) trunks.setMatrixAt(count, mat.makeTranslation(x, 2.5, z))
        count++
      }
      if (wide) {
        for (let i = 0; i < trees.length; i += 5) plant(i)
      } else
        for (let a = ix - radius; a <= ix + radius; a++)
          for (let b = iz - radius; b <= iz + radius; b++) grid.get(a + ',' + b)?.forEach(plant)
    }
    leaves.count = count
    trunks.count = wide ? 0 : count
    trunks.visible = !wide
    leaves.instanceMatrix.needsUpdate = trunks.instanceMatrix.needsUpdate = true
    if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true
    leaves.frustumCulled = trunks.frustumCulled = false
  }
  leaves.castShadow = leaves.receiveShadow = true
  scene.add(leaves, trunks)
  return { water, clock, river, surface, lanes, streetlights, populate, prepare }
}
