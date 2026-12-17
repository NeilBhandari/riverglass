import * as T from 'three'
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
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
  // Batch by stroke style, regardless of how many transfers or stops are in a day.
  // Only the small dash uniforms change while the camera or a vehicle moves.
  function strokes(dots: boolean) {
    const geometry = new LineSegmentsGeometry()
    const lines: LineSegments2[] = []
    const create = (width: number, order: number, colored: boolean, dashed: boolean) => {
      const material = new LineMaterial({
        linewidth: width,
        vertexColors: colored,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        fog: false,
        dashed,
        dashSize: dots ? width : 6,
        gapSize: dots ? 10 - width : 57,
      })
      if (dots) {
        // Round the individual walking dots. The line distance is shared across
        // adjacent vertices so the pattern doesn't reset at every short edge.
        material.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            'if ( mod( vLineDistance + dashOffset, dashSize + gapSize ) > dashSize ) discard;',
            'if (length(vec2((mod(vLineDistance + 5., 10.)-5.)*2./dashSize,vUv.x))>1.) discard;',
          )
        }
      }
      const mesh = new LineSegments2(geometry, material)
      mesh.visible = false
      mesh.renderOrder = order
      lines.push(mesh)
      group.add(mesh)
      return material
    }
    create(dots ? 7.8 : 9, 50, false, dots)
    create(dots ? 4.7 : 5.3, 51, true, dots)
    const glint = dots ? undefined : create(2.5, 52, false, true)
    if (glint) glint.opacity = 0.82
    function set(positions: number[], colors: number[]) {
      for (const line of lines) line.visible = positions.length > 0
      if (!positions.length) return
      geometry.dispose()
      geometry.setPositions(positions)
      geometry.setColors(colors)
      lines[0].computeLineDistances()
    }
    function frame(scale: number, time: number) {
      if (!lines[0].visible) return
      for (const line of lines) line.material.dashScale = scale
      if (glint) glint.dashOffset = -time * 0.026
    }
    return { set, frame }
  }
  const road = strokes(false),
    foot = strokes(true)
  const interchanges = new T.Points(
    new T.BufferGeometry(),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      vertexColors: true,
      uniforms: { diameter: { value: 15 } },
      vertexShader: `
      uniform float diameter;
      varying vec3 tint;
      void main(){
        tint=color;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=diameter;
      }`,
      fragmentShader: `
      varying vec3 tint;
      void main(){
        float r=length(gl_PointCoord-.5)*2.;
        if(r>1.)discard;
        vec3 c=mix(vec3(1.),tint,smoothstep(.34,.46,r)*(1.-smoothstep(.71,.82,r)));
        gl_FragColor=vec4(c,1.-smoothstep(.9,1.,r));
        #include <colorspace_fragment>
      }`,
    }),
  )
  interchanges.visible = false
  interchanges.renderOrder = 55
  group.add(interchanges)
  const cursor = new T.Group()
  const accent = new T.MeshBasicMaterial({
    color: 0x1658ed,
    depthTest: false,
    depthWrite: false,
    transparent: true,
  })
  for (const [i, r] of [1, 0.76, 0.32].entries()) {
    const circle = new T.Mesh(
      new T.SphereGeometry(r, 16, 10),
      i === 1
        ? accent
        : new T.MeshBasicMaterial({
            color: 0xffffff,
            depthTest: false,
            depthWrite: false,
            transparent: true,
          }),
    )
    circle.renderOrder = 60 + i
    cursor.add(circle)
  }
  cursor.visible = group.visible = false
  group.add(cursor)
  let current: RouteLeg[] | undefined
  function update(layer?: TripLayer) {
    group.visible = !!layer?.track?.length
    if (!layer?.track?.length) {
      current = undefined
      return
    }
    if (current === layer.track) return
    current = layer.track
    const solid: number[] = [],
      solidColors: number[] = [],
      dots: number[] = [],
      dotColors: number[] = [],
      marks: number[] = [],
      rings: number[] = []
    const tint = new T.Color()
    for (const leg of layer.track) {
      for (const section of leg.sections) {
        const walk = section.kind === 'walk'
        const positions = walk ? dots : solid,
          colors = walk ? dotColors : solidColors
        const { r, g, b } = tint.set(section.color)
        for (let i = section.start; i < section.end; i++) {
          if (leg.offsets[i] === leg.offsets[i + 1]) continue
          const [x, z] = leg.points[i],
            [u, v] = leg.points[i + 1]
          positions.push(x, 3, z, u, 3, v)
          colors.push(r, g, b, r, g, b)
        }
        if (section.ride)
          for (const i of [section.start, section.end]) {
            const [x, z] = leg.points[i]
            marks.push(x, 4, z)
            rings.push(r, g, b)
          }
      }
    }
    road.set(solid, solidColors)
    foot.set(dots, dotColors)
    interchanges.visible = marks.length > 0
    interchanges.geometry.dispose()
    interchanges.geometry = new T.BufferGeometry()
    if (marks.length) {
      interchanges.geometry.setAttribute('position', new T.Float32BufferAttribute(marks, 3))
      interchanges.geometry.setAttribute('color', new T.Float32BufferAttribute(rings, 3))
    }
  }
  function frame(range: number, height: number, ratio: number, time: number) {
    if (!group.visible) return
    const scale = (height * 1.5) / Math.max(range, 1)
    road.frame(scale, time)
    foot.frame(scale, time)
    interchanges.material.uniforms.diameter.value = (range > 5000 ? 12 : 16) * ratio
  }
  return { group, update, cursor, accent, frame }
}
