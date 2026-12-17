import * as T from 'three'
import { gunzipSync, strFromU8 } from 'fflate'
import { citywide, keepBuilding, readCity } from './cityData.ts'
import { world } from './district.ts'
import type { Point, Building } from './geo.ts'
import type { terrain } from './ground.ts'
import { overviewAt, wantedOverview, type Section } from './overview.ts'
import { tileStream } from './tileStream.ts'

type Outline = [number, number, string, string, string, number[], ...number[][]]
type MapFile = Pick<Section, 'roads' | 'greens' | 'key'> & { b: Outline[] }
const palette = ['#d2bcad', '#dfd5c7', '#c8c3b7', '#acbdc5', '#d9c8b5', '#c9b5a4', '#b1bdc0'].map(
  (v) => new T.Color(v),
)
const ref = (id: number) => (id < 0 ? 'relation/' + -id : 'way/' + id)

// Indexed caps and walls share vertices. Construct one mesh per section,
// not one scene object or material per house.
function* blocks(rows: Outline[], x: number, z: number, material: T.Material) {
  const coords: number[] = [],
    tri: number[] = [],
    colors: number[] = [],
    pick: number[] = []
  for (let i = 0; i < rows.length; i++) {
    if (i % 80 === 0) yield
    const [id, height, , , , ...footprint] = rows[i]
    const rings = footprint
      .map((ring) => {
        const pts: T.Vector2[] = []
        for (let j = 0; j < ring.length; j += 2)
          pts.push(new T.Vector2(x + ring[j] / 10, z + ring[j + 1] / 10))
        return pts
      })
      .filter((r) => r.length >= 3)
    if (!rings.length) continue
    const start = coords.length / 3
    const faces = T.ShapeUtils.triangulateShape(rings[0], rings.slice(1))
    const tone = palette[Math.abs(id) % palette.length]
    for (const ring of rings) {
      const base = coords.length / 3
      for (let j = 0; j < ring.length; j++) {
        const p = ring[j],
          u = base + 2 * j,
          v = base + 2 * ((j + 1) % ring.length)
        coords.push(p.x, height, p.y, p.x, 0, p.y)
        pick.push(i, i)
        for (const f of [1, 0.69]) colors.push(255 * tone.r * f, 255 * tone.g * f, 255 * tone.b * f)
        tri.push(u, u + 1, v, v, u + 1, v + 1)
      }
    }
    for (const [a, b, c] of faces) tri.push(start + 2 * a, start + 2 * b, start + 2 * c)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
  g.setAttribute('pick', new T.Uint16BufferAttribute(pick, 1))
  g.setAttribute('color', new T.Uint8BufferAttribute(colors, 3, true))
  g.setIndex(tri)
  g.computeBoundingSphere()
  const mesh = new T.Mesh(g, material)
  mesh.castShadow = mesh.receiveShadow = true
  mesh.userData.cityPick = (i: number): Building => {
    const [id, height, kind, name, address, ring] = rows[i]
    let a = 0,
      b = 0
    for (let j = 0; j < ring.length; j += 2) {
      a += ring[j]
      b += ring[j + 1]
    }
    const center = world([x + a / (5 * ring.length), z + b / (5 * ring.length)])
    const record = {
      modeled: true,
      id: ref(id),
      height,
      kind,
      name,
      address,
      center,
      anchor: center,
      levels: null,
      base: 0,
      rings: [],
      parts: [],
    }
    keepBuilding(record)
    return record
  }
  return mesh
}
export function cityLayer(scene: T.Scene, batches: T.Mesh[], ground: ReturnType<typeof terrain>) {
  const material = new T.MeshStandardMaterial({
    side: T.DoubleSide,
    flatShading: true,
    vertexColors: true,
    roughness: 0.86,
  })
  const night = { value: 0 }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.cityNight = night
    shader.vertexShader =
      'varying vec3 cityPos;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n cityPos=position;',
      )
    shader.fragmentShader =
      'varying vec3 cityPos; uniform float cityNight;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
   #include <color_fragment>
   vec3 face=normalize(cross(dFdx(cityPos),dFdy(cityPos)));
   if(abs(face.y)<.5){
     vec2 pane=vec2((abs(face.x)>abs(face.z)?cityPos.z:cityPos.x)/3.,cityPos.y/3.2);
     vec2 f=abs(fract(pane)-.5);
     float glass=(1.-smoothstep(.26,.32,max(f.x,f.y)))*(1.-smoothstep(220.,680.,length(vViewPosition)));
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.16,.26,.32),glass*.78);
     float lit=step(.53,fract(sin(dot(floor(pane),vec2(8.73,52.17)))*1263.31));
     totalEmissiveRadiance+=vec3(1.,.62,.23)*glass*lit*cityNight;
   }`,
      )
  }
  const sections = Object.fromEntries(
    Object.entries(citywide?.sections ?? {}).map(([k, [file, bytes]]) => [k, { file, bytes }]),
  )
  const live = new Map<string, T.Group>()
  function prepare(key: string, raw: Uint8Array) {
    const group = new T.Group()
    const [x, z] = key.split('_').map((n) => Number(n) * 1200)
    let mesh: T.Mesh | undefined
    let groundJob: { show: () => void; dispose: () => void } | undefined
    function* draw() {
      if (raw.length !== sections[key].bytes) throw Error('Truncated city section')
      const data: MapFile = JSON.parse(strFromU8(gunzipSync(raw)))
      if (data.key !== key) throw Error('Stale city section')
      yield
      groundJob = yield* ground.prepare(
        { ...data, key: 'city-' + key, trees: [], blocks: {}, infill: [] },
        group,
      )
      yield
      if (data.b.length) {
        mesh = yield* blocks(data.b, x, z, material)
        group.add(mesh)
      }
    }
    const job = draw()
    return {
      step(until: number) {
        do {
          if (job.next().done) return true
        } while (performance.now() < until)
        return false
      },
      show() {
        if (mesh) batches.push(mesh)
        scene.add(group)
        live.set(key, group)
        groundJob?.show()
      },
      dispose() {
        const i = mesh ? batches.indexOf(mesh) : -1
        if (i >= 0) batches.splice(i, 1)
        live.delete(key)
        group.removeFromParent()
        groundJob?.dispose()
        group.traverse((o) => {
          if (o instanceof T.Mesh || o instanceof T.Points) o.geometry.dispose()
        })
      },
    }
  }
  const mobile = window.innerWidth <= 900 || matchMedia('(pointer: coarse)').matches
  const stream = tileStream(sections, 1200, readCity, prepare, mobile ? 6 : 8, {
    at: overviewAt,
    select: wantedOverview,
    budget: 2,
    wide: 0,
  })
  const abort = new AbortController()
  let overview: T.InstancedMesh | undefined,
    loading = false
  let floor: T.Mesh<T.PlaneGeometry, T.MeshStandardMaterial> | undefined
  let lastTry = -Infinity
  const farMat = new T.MeshStandardMaterial({ color: '#b2b9bc' })
  async function load() {
    if (!citywide || loading || overview || performance.now() - lastTry < 12000) return
    lastTry = performance.now()
    loading = true
    try {
      const [raw, raster] = await Promise.all([
        readCity(citywide.districts[0], abort.signal),
        readCity(citywide.backdrop, abort.signal),
      ])
      const image = await createImageBitmap(new Blob([new Uint8Array(raster)], { type: 'image/webp' }), {
        imageOrientation: 'flipY',
      })
      if (abort.signal.aborted) {
        image.close()
        return
      }
      const texture = new T.Texture(image)
      texture.colorSpace = T.SRGBColorSpace
      texture.needsUpdate = true
      floor = new T.Mesh(
        new T.PlaneGeometry(49152, 49152, 8, 8),
        new T.MeshStandardMaterial({ map: texture, roughness: 1 }),
      )
      floor.rotation.x = -Math.PI / 2
      floor.position.set(-9424, 1.45, 6576)
      floor.visible = false
      scene.add(floor)
      if (abort.signal.aborted) return
      const rows: number[][] = JSON.parse(strFromU8(gunzipSync(raw)))
      overview = new T.InstancedMesh(new T.BoxGeometry(), farMat, rows.length)
      const m = new T.Matrix4()
      rows.forEach(([x, z, h, w], i) =>
        overview!.setMatrixAt(i, m.makeScale(w, h, w).setPosition(x, h * 0.5, z)),
      )
      scene.add(overview)
    } catch {
      /* Detail is independent of the distant silhouette. */
    } finally {
      loading = false
    }
  }
  function update(center: Point, range: number, current?: Point, ahead?: Point) {
    if (!citywide) return
    const wide = Number.isFinite(range) && range > 2350
    if (wide && !overview) void load()
    if (overview) overview.visible = wide && range < 11500
    if (floor) {
      // During a snap, keep the already loaded street backdrop until the
      // destination's geometry is ready. Never delay the camera or request
      // additional data just to bridge those frames.
      const at = current && overviewAt(current, 1200)
      floor.visible = wide || !!(at && Number.isFinite(range) && sections[at] && !live.has(at))
      floor.position.y = range > 6500 ? 1.45 : 0.04
    }
    const ready = (!wide || !overview) && Number.isFinite(range)
    stream.update(
      wide || !Number.isFinite(range) ? [0, 0] : center,
      wide ? Infinity : range,
      wide ? undefined : current,
      wide ? undefined : ahead,
    )
    for (const group of live.values()) {
      group.visible = ready
      for (const child of group.children) child.visible = ready
    }
  }
  return {
    update,
    stats: stream.stats,
    night,
    dispose() {
      abort.abort()
      stream.dispose()
      if (floor) {
        floor.removeFromParent()
        floor.geometry.dispose()
        ;(floor.material.map?.image as ImageBitmap | undefined)?.close()
        floor.material.map?.dispose()
        floor.material.dispose()
      }
      if (overview) {
        overview.removeFromParent()
        overview.geometry.dispose()
        overview.dispose()
      }
      material.dispose()
      farMat.dispose()
    },
  }
}
