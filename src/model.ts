import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  prismGeometry,
  createDynamicFacadeMaterial,
  autoFacadeName,
  DYNAMIC_FACADE_STYLES,
} from './upstream/facade_dynamic.js'
import { shapeFromLocalPolygon, ROAD_WIDTH_BY_CLASS } from './upstream/surfaces.js'
import { detailTiles } from './detailTiles.ts'
import { riverReflection } from './river.ts'
import { neighborhoodLayer } from './neighborhoods.ts'
import { buildings, city, local, stops } from './district.ts'
import { extent, type Building, type Point, type Polygon } from './geo.ts'

const poly = (ring: Polygon) => shapeFromLocalPolygon(ring.map((h) => h.map(local)))!
const colors: Record<string, [string, string, string]> = {
  Glass: ['#c6dae3', '#467695', '#adc9d1'],
  Office: ['#e6edf2', '#486682', '#f6eedf'],
  Heritage: ['#fff1d9', '#816f64', '#f6ede2'],
  Brick: ['#dab398', '#624f4e', '#d4b19e'],
  Modern: ['#e6e8e4', '#5f819b', '#fbf7f1'],
  Civic: ['#e2d9c6', '#7b8288', '#f4ece1'],
  Loft: ['#e3cbbc', '#887b78', '#e2d6c7'],
  Apartment: ['#f4e3ca', '#968778', '#f4e9d9'],
}
function chooseStyle(b: Building, seed: number, levels: number) {
  if (stops.includes(b)) return 'Heritage'
  if (b.kind === 'tower') return 'Glass'
  const name = autoFacadeName(b.kind, levels, seed)
  if (name === 'Glass' && seed % 3 !== 0) return seed % 2 ? 'Office' : 'Modern'
  return name in colors ? name : seed % 2 ? 'Apartment' : 'Loft'
}

export function buildModel(scene: T.Scene) {
  const facades = new Map<string, T.MeshStandardMaterial>()
  const reflectedSky = { value: new T.Color() }
  const roof = new T.MeshStandardMaterial({ color: '#c9d2d8', roughness: 0.94 })
  const edgeMaterial = new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.74 })
  const detail = detailTiles(scene, edgeMaterial)
  const coreGroups = new Map<string, T.BufferGeometry[]>()
  const batches: T.Mesh[] = []
  const solids = new Map<string, T.BufferGeometry[]>()
  const glow = new T.MeshBasicMaterial({
    color: 0x1266ff,
    opacity: 0.48,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  })
  const hover = glow.clone()
  hover.opacity = 0.29
  const highlights = [new T.Group(), new T.Group()]
  scene.add(...highlights)

  // Upstream non-indexed prisms preserve both architectural UVs and a per-face pick index.
  function extrude(
    b: Building,
    index: number,
    groups: Map<string, T.BufferGeometry[]>,
    edges: number[],
  ) {
    const distant = groups !== coreGroups
    const seed = Number(b.id.split('/')[1]) % 4001
    const shapes: T.BufferGeometry[] = []
    for (const v of [b, ...b.parts]) {
      const { top, base: bottom } = extent(b, v)
      const levels =
        v.levels && top / v.levels > 2.1 && top / v.levels < 6.5
          ? v.levels
          : Math.max(1, Math.round(top / 3.65))
      const style = distant
        ? levels > 12
          ? 'Office'
          : seed % 2
            ? 'Brick'
            : 'Office'
        : chooseStyle(b, seed, levels)
      if (!facades.has(style)) {
        const [tone, glass, frame] = colors[style]
        const mat = createDynamicFacadeMaterial(style, { color: new T.Color(tone), seed, anisotropy: 2 })
        const u = mat.userData.dynFacade.uniforms
        u.uDynGlass.value.fromArray(new T.Color(glass).toArray())
        u.uDynFrame.value.fromArray(new T.Color(frame).toArray())
        u.uDynB.value.y = 0.89
        u.uDynA.value.w = 0
        const compile = mat.onBeforeCompile
        mat.onBeforeCompile = (shader, renderer) => {
          compile.call(mat, shader, renderer)
          shader.uniforms.uSkyTone = reflectedSky
          shader.fragmentShader =
            'uniform vec3 uSkyTone;\n' +
            shader.fragmentShader
              .replace(
                'float litShare = 0.25 + 0.35 * bH3;',
                'float litShare = .12 + .31*bH3 + .21*planxDynHash(vec2(fCell.y,bSeed));',
              )
              .replace(
                'if (uDynNight > 0.5) totalEmissiveRadiance = planxDynLit * 1.2;',
                `float skyMix = smoothstep(-.18,.62,-normalize(vViewPosition).y);
             totalEmissiveRadiance = planxDynLit * vec3(1.03,.83,.59)*uDynNight*(.23 + .86*planxDynHash(vec2(fCell.y,bSeed)));
             totalEmissiveRadiance += planxDynGlass * (0.03 + 0.26*skyMix) * uSkyTone;`,
              )
        }
        mat.customProgramCacheKey = () => 'riverglass-windows-v2'
        mat.side = T.FrontSide
        facades.set(style, mat)
      }
      for (const rings of v.rings) {
        const g = prismGeometry(poly(rings), top - bottom, {
          floor: top / levels,
          bay: DYNAMIC_FACADE_STYLES[style].bay,
          z0: bottom,
        })
        if (!g) continue
        g.translate(0, bottom, 0)
        g.setAttribute(
          'pick',
          new T.Uint16BufferAttribute(new Uint16Array(g.attributes.position.count).fill(index), 1),
        )
        shapes.push(g)
        if (!distant)
          for (const ring of rings) {
            const line = ring.map(local)
            for (let i = 1; i < line.length; i++)
              edges.push(line[i - 1][0], top + 0.18, line[i - 1][1], line[i][0], top + 0.18, line[i][1])
          }
        if (!groups.has(style)) groups.set(style, [])
        groups.get(style)!.push(g)
      }
    }
    return shapes
  }
  city.buildings.forEach((b, i) =>
    solids.set(b.id, extrude(b, i, coreGroups, detail.add(local(b.center)))),
  )
  function batch(name: string, shapes: T.BufferGeometry[]) {
    const g = mergeGeometries(shapes)!
    // Regroup caps and walls via one index buffer, two calls per style.
    const indices: number[] = []
    for (let n = 0; n < 2; n++) {
      let offset = 0
      const start = indices.length
      for (const geo of shapes) {
        const part = geo.groups[n]
        for (let k = 0; k < part.count; k++) indices.push(offset + part.start + k)
        offset += geo.attributes.position.count
      }
      g.addGroup(start, indices.length - start, n)
    }
    g.setIndex(indices)
    const mesh = new T.Mesh(g, [roof, facades.get(name)!])
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }
  for (const [name, parts] of coreGroups) {
    const mesh = batch(name, parts)
    scene.add(mesh)
    batches.push(mesh)
  }
  const activeIds: (string | undefined)[] = []
  const neighborhoods = neighborhoodLayer(scene, batches, solids, extrude, batch, () => {
    highlight(activeIds[0], false)
    highlight(activeIds[1], true)
  })
  function highlight(id: string | undefined, select: boolean) {
    activeIds[select ? 1 : 0] = id
    const group = highlights[select ? 1 : 0]
    group.clear()
    for (const g of solids.get(id || '') ?? []) group.add(new T.Mesh(g, select ? glow : hover))
  }
  function pick(ray: T.Raycaster) {
    const hit = ray.intersectObjects(
      batches.filter((m) => m.visible),
      false,
    )[0]
    if (!hit?.face) return
    const index = hit.instanceId ?? (hit.object as T.Mesh).geometry.attributes.pick.getX(hit.face.a)
    const ids = hit.object.userData.ids
    return ids ? buildings.get(ids[index]) : city.buildings[index]
  }
  const ground = terrain(scene)
  return {
    highlight,
    pick,
    batches,
    neighborhoods,
    detail,
    populate: ground.populate,
    clock: ground.clock,
    reflections(on: boolean) {
      ground.surface.visible = !on
      ground.river.mirror.visible = on
    },
    lighting(night: number, gold: number, reflection: T.Color) {
      edgeMaterial.opacity = 0.51 - 0.485 * night
      reflectedSky.value.copy(reflection)
      for (const m of facades.values()) m.userData.dynFacade.uniforms.uDynNight.value = night
      ground.water.color
        .set('#249caf')
        .lerp(new T.Color('#92638a'), gold * 0.68)
        .lerp(new T.Color('#184975'), night)
      for (const road of ground.lanes) road.emissiveIntensity = night * 0.52
      ground.river.change(night, gold)
      ground.streetlights.material.uniforms.night.value = night
      ground.streetlights.visible = night > 0.04
    },
    dispose() {
      neighborhoods.dispose()
      solids.forEach((list) => list.forEach((g) => g.dispose()))
      ground.river.mirror.getRenderTarget().dispose()
      glow.dispose()
      hover.dispose()
      facades.forEach((m) => m.map?.dispose())
    },
  }
}

function terrain(scene: T.Scene) {
  const [w, s, e, n] = city.groundBounds ?? city.bounds
  const [x0, z0] = local([w, s]),
    [x1, z1] = local([e, n])
  const base = new T.Mesh(
    new T.BoxGeometry(x1 - x0, 14, z0 - z1),
    new T.MeshStandardMaterial({ color: '#dce4e5' }),
  )
  base.position.set((x0 + x1) / 2, -7, (z0 + z1) / 2)
  base.receiveShadow = true
  scene.add(base)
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
  function layer(polys: Polygon[], tint: string, y: number) {
    const coords: number[] = [],
      indices: number[] = []
    for (const p of polys) {
      const rings = p.map((r) => r.map((point) => new T.Vector2(...local(point))))
      const triangles = T.ShapeUtils.triangulateShape(rings[0], rings.slice(1))
      const base = coords.length / 3
      for (const ring of rings) for (const pt of ring) coords.push(pt.x, y, pt.y)
      for (const [a, b, c] of triangles) indices.push(base + a, base + b, base + c)
    }
    land.set(tint, groundMesh(coords, indices, -1))
  }
  layer(city.greens, '#9cbe82', 0.13)
  layer(city.water, '#249caf', 0.38)
  layer(city.bridges, '#b5ab9d', 0.69)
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
  for (const [hw, tagged, bridge, points] of city.roads) {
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
  streetlights.visible = false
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
  for (const [color, g] of land) {
    const isWater = color === '#249caf'
    const m = isWater ? water : new T.MeshStandardMaterial({ color, side: T.DoubleSide })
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
    city.trees.length,
  )
  const trunks = new T.InstancedMesh(
    new T.CylinderGeometry(0.27, 0.35, 5, 4, 1, true),
    new T.MeshStandardMaterial({ color: '#8d7256' }),
    city.trees.length,
  )
  // Reuse two instance buffers as the camera crosses 180 m blocks. The
  // miniature overview uses a sparse canopy, with trunks only at close range.
  const trees = city.trees.map(local)
  const colors = ['#80a549', '#588954', '#73a368', '#96b559'].map((x) => new T.Color(x))
  const mat = new T.Matrix4()
  const grid = new Map<string, number[]>()
  trees.forEach(([x, z], i) => {
    const key = Math.floor(x / 180) + ',' + Math.floor(z / 180)
    if (!grid.has(key)) grid.set(key, [])
    grid.get(key)!.push(i)
  })
  let last = ''
  function populate([x, z]: Point, range: number) {
    const wide = range >= 1100
    const ix = Math.floor(x / 180),
      iz = Math.floor(z / 180)
    const radius = Math.max(2, Math.ceil(range / 180))
    const key = wide ? 'wide' : ix + ',' + iz + ',' + radius
    if (key === last) return
    last = key
    let count = 0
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
    leaves.count = count
    trunks.count = wide ? 0 : count
    trunks.visible = !wide
    leaves.instanceMatrix.needsUpdate = trunks.instanceMatrix.needsUpdate = true
    if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true
    leaves.frustumCulled = trunks.frustumCulled = false
  }
  leaves.castShadow = leaves.receiveShadow = true
  scene.add(leaves, trunks)
  return { water, clock, river, surface, lanes, streetlights, populate }
}
