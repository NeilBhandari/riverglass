import * as T from 'three'
import { gunzipSync, strFromU8 } from 'fflate'
import { buildings, neighborhoods } from './district.ts'
import { height, type Building, type Polygon, type Volume } from './geo.ts'
import { tileStream } from './tileStream.ts'

declare const __RIVERGLASS_OFFLINE__: Record<string, string> | null
type Payload = {
  buildings: [string, Polygon[], Volume[], number | null, number | null, number][]
  paths: number[]
}
const offline = __RIVERGLASS_OFFLINE__

export function exportTiles() {
  return Object.fromEntries(
    Object.values(neighborhoods.tiles).map(({ file }) => [
      file,
      offline
        ? JSON.parse(strFromU8(gunzipSync(Uint8Array.from(atob(offline[file]), (c) => c.charCodeAt(0)))))
        : new URL('/riverglass-tiles/' + file, location.origin).href,
    ]),
  )
}

async function load(file: string, signal: AbortSignal): Promise<Payload> {
  if (offline) {
    // Yield to the frame that moves the camera before decoding local detail.
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    signal.throwIfAborted()
    return JSON.parse(
      strFromU8(gunzipSync(Uint8Array.from(atob(offline[file]), (c) => c.charCodeAt(0)))),
    )
  }
  const response = await fetch('/riverglass-tiles/' + file, { signal, credentials: 'omit' })
  if (!response.ok) throw Error('Tile unavailable')
  return response.json()
}

type Groups = Map<string, T.BufferGeometry[]>
type Extrude = (b: Building, index: number, groups: Groups, outline: number[]) => T.BufferGeometry[]
type Batch = (style: string, shapes: T.BufferGeometry[]) => T.Mesh
export function neighborhoodLayer(
  scene: T.Scene,
  batches: T.Mesh[],
  solids: Groups,
  extrude: Extrude,
  batch: Batch,
  redraw: () => void,
) {
  const { tiles, size } = neighborhoods
  const cube = new T.BoxGeometry()
  const overview = new Map<string, T.InstancedMesh>()
  const live = new Map<string, T.Mesh[]>()
  const material = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 })
  const pavement = new T.MeshBasicMaterial({ color: '#eeede6' })
  const matrix = new T.Matrix4()
  const tones = ['#c0cedb', '#dad6cd', '#b6c8d5', '#d0bcae', '#d8dcdc'].map((c) => new T.Color(c))
  for (const [key, record] of Object.entries(tiles)) {
    const { boxes } = record
    if (!boxes.length) continue
    const mesh = new T.InstancedMesh(cube, material, boxes.length)
    mesh.userData.ids = boxes.map((b) => b[0])
    boxes.forEach(([id, , , , , , , , x, z, width, depth, angle], i) => {
      const h = height(buildings.get(id)!)
      matrix
        .makeRotationY(-angle)
        .scale(new T.Vector3(width, h, depth))
        .setPosition(x, h / 2, z)
      mesh.setMatrixAt(i, matrix)
      mesh.setColorAt(i, tones[i % tones.length])
    })
    mesh.computeBoundingSphere()
    overview.set(key, mesh)
    scene.add(mesh)
    batches.push(mesh)
  }
  function prepare(key: string, data: Payload) {
    const { boxes } = tiles[key]
    if (!Array.isArray(data.paths) || data.paths.length % 4 || data.buildings.length !== boxes.length)
      throw Error('Invalid tile')
    const ids = boxes.map((b) => b[0])
    const groups: Groups = new Map()
    const objects: T.Mesh[] = []
    const shapes: Groups = new Map()
    let i = 0,
      shown = false,
      styles: [string, T.BufferGeometry[]][] | undefined
    function step(until: number) {
      while (i < data.buildings.length) {
        const [id, rings, parts, h, levels, base] = data.buildings[i]
        if (ids[i] !== id) throw Error('Tile version mismatch')
        const b = { ...buildings.get(id)!, rings, parts, height: h, levels, base }
        shapes.set(id, extrude(b, i, groups, []))
        i++
        if (performance.now() >= until) return false
      }
      styles ??= [...groups]
      while (styles.length) {
        const mesh = batch(...styles.pop()!)
        mesh.userData.ids = ids
        objects.push(mesh)
        if (performance.now() >= until) return false
      }
      const paths = data.paths
      if (paths.length) {
        const vertices: number[] = []
        for (let j = 0; j < paths.length; j += 4) {
          const x = paths[j],
            z = paths[j + 1],
            u = paths[j + 2],
            v = paths[j + 3]
          const scale = 1.15 / Math.max(0.1, Math.hypot(u - x, v - z))
          const a = (v - z) * scale,
            b = (x - u) * scale
          vertices.push(
            x + a,
            0.22,
            z + b,
            x - a,
            0.22,
            z - b,
            u - a,
            0.22,
            v - b,
            x + a,
            0.22,
            z + b,
            u - a,
            0.22,
            v - b,
            u + a,
            0.22,
            v + b,
          )
        }
        const g = new T.BufferGeometry()
        g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
        objects.push(new T.Mesh(g, pavement))
      }
      return true
    }
    function show() {
      shown = true
      live.set(key, objects)
      const proxy = overview.get(key)
      if (proxy) proxy.visible = false
      for (const mesh of objects) {
        scene.add(mesh)
        if (mesh.userData.ids) batches.push(mesh)
      }
      for (const [id, list] of shapes) solids.set(id, list)
      redraw()
    }
    function dispose() {
      if (shown) {
        live.delete(key)
        const proxy = overview.get(key)
        if (proxy) proxy.visible = true
        for (const id of shapes.keys()) solids.delete(id)
        redraw()
      }
      for (const mesh of objects) {
        const index = batches.indexOf(mesh)
        if (index >= 0) batches.splice(index, 1)
        scene.remove(mesh)
        mesh.geometry.dispose()
      }
      for (const list of shapes.values()) for (const g of list) g.dispose()
      shapes.clear()
      groups.clear()
    }
    return { show, step, dispose }
  }
  pavement.side = T.DoubleSide
  const stream = tileStream(tiles, size, load, prepare)
  // The atlas extends several kilometers past the skyline. Skip whole
  // cells beyond the fog plane, including their instanced proxy buildings.
  const cells = Object.keys(tiles).map((key) => {
    const [x, z] = key.split('_').map(Number)
    return { key, x: (x + 0.5) * size, z: (z + 0.5) * size }
  })
  const direction = new T.Vector3()
  function cull(camera: T.Camera, far: number) {
    camera.getWorldDirection(direction)
    const p = camera.position
    for (const cell of cells) {
      const depth =
        (cell.x - p.x) * direction.x + (cell.z - p.z) * direction.z + (100 - p.y) * direction.y
      const visible = depth < far + 570 && depth > -570
      const proxy = overview.get(cell.key)
      const detailed = live.get(cell.key)
      if (proxy) proxy.visible = visible && !detailed
      if (detailed) for (const mesh of detailed) mesh.visible = visible
    }
  }
  return {
    ...stream,
    cull,
    dispose() {
      stream.dispose()
      for (const mesh of overview.values()) {
        scene.remove(mesh)
        mesh.dispose()
      }
      cube.dispose()
      material.dispose()
      pavement.dispose()
    },
  }
}
