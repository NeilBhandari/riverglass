import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  prismGeometry,
  createDynamicFacadeMaterial,
  autoFacadeName,
  DYNAMIC_FACADE_STYLES,
} from './upstream/facade_dynamic.js'
import { shapeFromLocalPolygon } from './upstream/surfaces.js'
import { detailTiles } from './detailTiles.ts'
import { terrain } from './ground.ts'
import { cityLayer } from './cityLayer.ts'
import { neighborhoodLayer } from './neighborhoods.ts'
import { buildings, city, local, stops } from './district.ts'
import { extent, type Building, type Polygon } from './geo.ts'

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
  city.buildings.forEach((b, i) => {
    if (b.rings.length) solids.set(b.id, extrude(b, i, coreGroups, detail.add(local(b.center))))
  })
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
  const ground = terrain(scene)
  const regional = cityLayer(scene, batches, ground)
  const neighborhoods = neighborhoodLayer(scene, batches, solids, extrude, batch, ground, () => {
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
    if (hit.object.userData.cityPick) return hit.object.userData.cityPick(index) as Building
    const ids = hit.object.userData.ids
    return ids ? buildings.get(ids[index]) : city.buildings[index]
  }
  return {
    highlight,
    pick,
    batches,
    neighborhoods,
    regional,
    detail,
    populate: ground.populate,
    clock: ground.clock,
    reflections(on: boolean) {
      ground.surface.visible = !on
      ground.river.mirror.visible = on
    },
    lighting(night: number, gold: number, reflection: T.Color) {
      regional.night.value = night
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
      ground.streetlights.material.visible = night > 0.04
    },
    dispose() {
      regional.dispose()
      neighborhoods.dispose()
      solids.forEach((list) => list.forEach((g) => g.dispose()))
      ground.river.mirror.getRenderTarget().dispose()
      glow.dispose()
      hover.dispose()
      facades.forEach((m) => m.map?.dispose())
    },
  }
}
