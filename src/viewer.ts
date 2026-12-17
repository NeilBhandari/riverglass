import { walkStats } from './walkClient.ts'
import { citywide } from './cityData.ts'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { gsap } from 'gsap'
import { createAtmosphere } from './atmosphere.ts'
import { nearestOnRoute, nearestTransfer } from './routeTrack.ts'
import { dayRoute, type TripLayer } from './dayRoute.ts'
import { buildModel } from './model.ts'
import { atTime, pathModel, duration, times } from './walk.ts'
import { city, local, stops } from './district.ts'
import { crown, type Building, type Point } from './geo.ts'

export type Marker = { key: string; point: Point; alt: number }
export type Playback = { playing: boolean; seconds: number; stop: number }
export const pin = (b: Building): Marker => {
  const top = crown(b)
  return { key: b.id, point: top.volume.anchor, alt: top.value }
}
const vector = (p: Point, y = 0) => {
  const [x, z] = local(p)
  return new T.Vector3(x, y, z)
}
const clamp = T.MathUtils.clamp
// Local camera positions in metres, looking into the measured district.
export const viewpoints = [
  { name: 'West along the river', from: [537, 149, 69], to: [0, 134, 44], fov: 67 },
  { name: 'Across downtown', from: [451, 206, -495], to: [-45, 161, 0], fov: 57 },
  { name: 'East along the river', from: [-540, 184, 170], to: [0, 158, 70], fov: 69 },
  { name: 'Millennium Park', from: [780, 148, 763], to: [90, 84, 724], fov: 60 },
  { name: 'Willis Tower', from: [-966, 305, 1570], to: [-819, 313, 1118], fov: 61 },
]
export function view(
  host: HTMLDivElement,
  onPick: (b?: Building) => void,
  onTime: (p?: Playback) => void,
) {
  const canvas = document.createElement('canvas')
  canvas.setAttribute(
    'aria-label',
    'Interactive model of downtown Chicago. Use arrow keys to pan, Shift and arrows to orbit, plus and minus to zoom.',
  )
  canvas.tabIndex = 0
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  })
  const mobile = () => host.clientWidth <= 900
  // Cap only the 3D drawing buffer. Keep text, controls and input in CSS pixels.
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  const pixelBudget = memory && memory <= 2 ? 360000 : memory && memory <= 4 ? 440000 : 560000
  let adaptive = false
  function resolution() {
    const density = window.devicePixelRatio || 1
    if (!mobile()) return Math.min(1.8, Math.max(1.35, density))
    if (adaptive) return 1
    const area = Math.max(1, host.clientWidth * host.clientHeight)
    return Math.max(1, Math.min(1.5, density, Math.sqrt(pixelBudget / area)))
  }
  renderer.setPixelRatio(resolution())
  host.append(canvas)
  const scene = new T.Scene()
  const bg = new T.Color('#e2ecf6')
  const fog = new T.Fog(bg, 900, 1630)
  scene.background = bg
  scene.fog = fog
  const camera = new T.PerspectiveCamera(37, 1, 2, citywide ? 200000 : 22000)
  const [west, south, east, north] = city.bounds
  const minPivot = vector([west, north])
  const maxPivot = vector([east, south], 270)
  const controls = new OrbitControls(camera, canvas)
  controls.enableDamping = true
  controls.dampingFactor = 0.16
  controls.minDistance = 145
  controls.maxDistance = citywide ? 135000 : 14500
  controls.minPolarAngle = 0.025
  controls.maxPolarAngle = 1.32
  controls.screenSpacePanning = false
  controls.mouseButtons = { LEFT: T.MOUSE.PAN, MIDDLE: T.MOUSE.DOLLY, RIGHT: T.MOUSE.ROTATE }
  controls.touches = { ONE: T.TOUCH.PAN, TWO: T.TOUCH.DOLLY_ROTATE }
  const sky = new T.HemisphereLight(0xf6faff, 0xa1c8f4, 1.83)
  const sun = new T.DirectionalLight(0xfff2de, 2.27)
  sun.position.set(570, 810, 310)
  Object.assign(sun.shadow.camera, {
    left: -690,
    right: 690,
    bottom: -690,
    top: 690,
    near: 1,
    far: 2000,
  })
  sun.shadow.camera.updateProjectionMatrix()
  const shadowSize = mobile() ? (memory && memory <= 4 ? 512 : 1024) : 2048
  sun.shadow.mapSize.set(shadowSize, shadowSize)
  sun.shadow.bias = -0.00017
  sun.shadow.normalBias = 0.55
  sun.castShadow = true
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  scene.add(sky, sun, sun.target)
  const model = buildModel(scene),
    route = pathModel(scene),
    daily = dayRoute(scene)
  const atmosphere = createAtmosphere(scene, fog, sky, sun)
  let lastActivity = performance.now()
  function wake() {
    lastActivity = performance.now()
  }
  controls.addEventListener('change', wake)
  function timeOfDay(hour: number) {
    wake()
    const { night, gold, reflection } = atmosphere.light(hour)
    sun.position.add(sun.target.position)
    model.lighting(night, gold, reflection, hour)
    renderer.shadowMap.needsUpdate = true
  }
  let skyline = true,
    vantage = 0,
    highQuality = true
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let planning = false,
    folded = false,
    active = false,
    overview = false,
    selected = '',
    pins: Marker[] = stops.map(pin)
  let itinerary: TripLayer | undefined
  let tracked: Point | undefined,
    ahead: Point | undefined,
    following = false
  let lastTrace = 0,
    velocity = 0
  function trace(
    point?: Point,
    next?: Point,
    snap = false,
    cinematic = false,
    color = '#1658ed',
    close = false,
  ) {
    wake()
    tracked = point
    ahead = next
    daily.accent.color.set(color)
    daily.cursor.visible = !!point
    if (!point) {
      following = false
      return
    }
    daily.cursor.position.set(point[0], 5, point[1])
    if (skyline || active) return
    const goal = new T.Vector3(point[0], 14, point[1])
    if (snap) {
      velocity = 0
      following = true
      overview = false
      selected = ''
      model.highlight(undefined, true)
      // Drain pan inertia so a jump made mid-drag cannot drift off target.
      const angle = controls.getAzimuthalAngle()
      controls.enableDamping = false
      controls.update()
      controls.enableDamping = true
      // A steep approach keeps street-level turns legible between tall towers.
      move(goal, close ? 205 : mobile() ? 455 : 500, close ? 0.36 : 0.18, angle, false)
      lastTrace = performance.now()
    } else if (following) {
      if (cinematic && next && !reduced.matches) {
        const now = performance.now()
        const t = Math.min(0.12, (now - lastTrace) * 0.001)
        const angle = controls.getAzimuthalAngle()
        const dx = point[0] - next[0],
          dz = point[1] - next[1]
        const delta = Math.hypot(dx, dz) < 10 ? 0 : Math.atan2(dx, dz) - angle
        const turn = clamp(Math.atan2(Math.sin(delta), Math.cos(delta)), -0.85, 0.85)
        const ease = 1 - Math.exp(-t * 2)
        velocity = T.MathUtils.lerp(velocity, turn, 1 - Math.exp(-t * 7))
        setCamera(
          goal,
          T.MathUtils.lerp(controls.getDistance(), close ? 240 : mobile() ? 580 : 655, ease),
          T.MathUtils.lerp(controls.getPolarAngle(), close ? 0.44 : 0.86, ease),
          angle + velocity * t * 0.65,
        )
        lastTrace = now
      } else {
        camera.position.add(goal.clone().sub(controls.target))
        controls.target.copy(goal)
      }
    }
  }
  let frameId = 0,
    frames = 0,
    first = 0,
    transition: gsap.core.Tween | undefined,
    tour: gsap.core.Tween | undefined
  let navigated = false
  const clock = { t: 0 }
  const overviewHeight = (range: number) => {
    const high = mobile()
      ? T.MathUtils.lerp(70, 95, T.MathUtils.smoothstep(host.clientHeight, 650, 820))
      : 180
    return T.MathUtils.lerp(38, high, T.MathUtils.smoothstep(range, 430, 1220))
  }
  const center = () => new T.Vector3(32, overviewHeight(dist()), 80)
  const mapTilt = 0.95
  const dist = () => {
    const h = host.clientHeight,
      w = host.clientWidth
    return mobile() ? clamp((1790 * 844) / h, 1490, 2110) : clamp((h / (w - 350)) * 1440, 1260, 2020)
  }
  const azimuth = () => (mobile() ? -0.012 : 0.4)
  const setCamera = (target: T.Vector3, r: number, phi: number, theta: number) => {
    controls.target.copy(target)
    camera.position.setFromSphericalCoords(r, phi, theta).add(target)
    controls.update()
  }
  function move(target: T.Vector3, r: number, phi: number, theta: number, animate = true, fov = 37) {
    wake()
    transition?.kill()
    navigated = false
    const startFov = camera.fov
    const start = controls.target.clone(),
      s = new T.Spherical().setFromVector3(camera.position.clone().sub(start))
    const endTheta = s.theta + Math.atan2(Math.sin(theta - s.theta), Math.cos(theta - s.theta))
    const orbiting = skyline && Math.abs(endTheta - s.theta) > 0.43
    function limit() {
      controls.enabled = true
      controls.maxPolarAngle = skyline ? 1.595 : 1.32
      if (skyline) {
        controls.minPolarAngle = 1.09
        controls.minDistance = r * 0.945
        controls.maxDistance = r * 1.17
        controls.minAzimuthAngle = theta - 0.235
        controls.maxAzimuthAngle = theta + 0.235
      }
    }
    if (!animate || reduced.matches) {
      camera.fov = fov
      camera.updateProjectionMatrix()
      limit()
      setCamera(target, r, phi, endTheta)
      return
    }
    controls.enabled = false
    const value = { p: 0 }
    transition = gsap.to(value, {
      p: 1,
      duration: orbiting ? 1.6 : 1.02,
      onComplete: limit,
      ease: 'power2.inOut',
      onUpdate: () => {
        const p = value.p
        camera.fov = T.MathUtils.lerp(startFov, fov, p)
        camera.updateProjectionMatrix()
        setCamera(
          new T.Vector3().lerpVectors(start, target, p),
          T.MathUtils.lerp(s.radius, r, p),
          T.MathUtils.lerp(s.phi, phi, p) - (orbiting ? Math.sin(p * Math.PI) * 0.43 : 0),
          T.MathUtils.lerp(s.theta, endTheta, p),
        )
      },
    })
  }
  function frame() {
    wake()
    const width = host.clientWidth,
      h = host.clientHeight
    renderer.setSize(width, h)
    camera.setViewOffset(
      width,
      h,
      !skyline && !mobile() && !folded && !active ? -166 : 0,
      !skyline && mobile() && !planning && !folded && !active ? 104 : 0,
      width,
      h,
    )
    camera.updateProjectionMatrix()
  }
  function mode(index: number, animate = true, directPick = false) {
    if (active) return
    skyline = index >= 0
    if (skyline) following = false
    controls.minPolarAngle = 0.025
    controls.maxPolarAngle = 1.66
    controls.minDistance = 145
    controls.maxDistance = citywide ? 135000 : 14500
    controls.minAzimuthAngle = -Infinity
    controls.maxAzimuthAngle = Infinity
    controls.enablePan = !skyline
    controls.rotateSpeed = skyline ? 0.23 : 1
    controls.mouseButtons.LEFT = skyline ? T.MOUSE.ROTATE : T.MOUSE.PAN
    controls.touches.ONE = skyline ? T.TOUCH.ROTATE : T.TOUCH.PAN
    controls.zoomSpeed = skyline ? 0.35 : 1
    canvas.setAttribute(
      'aria-label',
      skyline
        ? 'Chicago skyline. Drag or use arrows to orbit. Select a building to inspect it on the map.'
        : 'Chicago map. Drag to pan, Shift and arrows to orbit, plus and minus to zoom.',
    )
    model.reflections(skyline && highQuality)
    model.highlight(undefined, false)
    route.group.visible = !skyline
    daily.group.visible = false
    frame()
    if (!skyline) {
      if (!directPick) home(animate)
      return
    }
    vantage = index
    selected = ''
    model.highlight(undefined, true)
    const v = viewpoints[vantage]
    const target = new T.Vector3(...v.to)
    const s = new T.Spherical().setFromVector3(new T.Vector3(...v.from).sub(target))
    move(target, s.radius, s.phi, s.theta, animate, v.fov + (mobile() ? 4 : 0))
  }
  function home(animate = true) {
    if (active) return
    following = false
    const itineraryPins = pins.filter((p) => itinerary?.ids.includes(p.key))
    if (itineraryPins.length) {
      overview = false
      const bounds = new T.Box3()
      for (const mark of itineraryPins) {
        bounds.expandByPoint(vector(mark.point, mark.alt))
        bounds.expandByPoint(vector(mark.point))
      }
      for (const path of itinerary!.paths) for (const point of path) bounds.expandByPoint(vector(point))
      const size = bounds.getSize(new T.Vector3())
      const target = bounds.getCenter(new T.Vector3())
      const h = host.clientHeight,
        w = host.clientWidth
      const usableW = Math.max(150, w - (mobile() ? 88 : 510))
      const usableH = Math.max(115, h - (mobile() ? 125 : 215))
      const phi = mobile() ? 0.84 : 0.95
      const across = size.x + (mobile() ? 0 : 0.17 * size.z)
      const vertical = size.z * Math.cos(phi) + size.y * Math.sin(phi)
      const fit = 1.58 * h * Math.max(across / usableW, vertical / usableH) + size.z * 0.24
      const r = clamp(fit, mobile() ? 715 : 1180, citywide ? 135000 : 14500)
      target.y = Math.max(mobile() ? 65 : 155, target.y)
      move(target, r, phi, mobile() ? 0 : 0.16, animate)
      return
    }
    overview = true
    move(center(), dist(), mapTilt, azimuth(), animate)
  }
  function focus(b?: Building, position?: Point, animate = true) {
    if (active) return
    following = false
    selected = b?.id ?? ''
    model.highlight(selected, true)
    if (b || position) {
      overview = false
      const c = b ? crown(b) : undefined,
        h = c?.value ?? 0
      const place = position ?? c!.volume.anchor
      const target = vector(place, h * 0.43)
      const r = Math.max(415, Math.min(1460, 320 + h * 1.84))
      move(
        target,
        r,
        h > 370 ? 0.94 : 0.68,
        clamp(controls.getAzimuthalAngle(), -Math.PI, Math.PI),
        animate,
      )
    }
  }
  function zoom(mult: number) {
    if (active || !controls.enabled) return
    transition?.kill()
    navigated = true
    const to = clamp(controls.getDistance() * mult, controls.minDistance, controls.maxDistance)
    const v = { r: controls.getDistance() },
      p = controls.getPolarAngle(),
      a = controls.getAzimuthalAngle()
    transition = gsap.to(v, {
      r: to,
      duration: reduced.matches ? 0 : 0.32,
      ease: 'power2.out',
      onUpdate: () => setCamera(controls.target, v.r, p, a),
    })
  }
  timeOfDay(12)
  mode(0, false)
  const ray = new T.Raycaster()
  function pick(x: number, y: number) {
    ray.setFromCamera(
      new T.Vector2((x / canvas.clientWidth) * 2 - 1, 1 - (2 * y) / canvas.clientHeight),
      camera,
    )
    return model.pick(ray)
  }
  let start: Point | undefined,
    hover = ''
  const unhover = () => {
    hover = ''
    model.highlight(undefined, false)
  }
  // OrbitControls listens in the bubble phase. Complete any camera flight
  // before it receives the first finger, even during the map entrance.
  let interrupted = false
  function beforeTouch(e: PointerEvent) {
    interrupted = false
    if (e.pointerType !== 'touch' || active || controls.enabled) return
    interrupted = true
    transition?.progress(1)
  }
  // The canvas handles taps on pointerup. Suppress native swipe inertia
  // here only, so a following button tap isn't swallowed by a fling.
  function ownCanvasGesture(e: TouchEvent) {
    if (e.cancelable) e.preventDefault()
  }
  canvas.addEventListener('touchstart', ownCanvasGesture, { passive: false })
  canvas.addEventListener('pointerdown', beforeTouch, true)
  canvas.onpointerdown = (e) => {
    if (active || !controls.enabled) return
    transition?.kill()
    if (!interrupted && e.isPrimary && e.button === 0) start = [e.clientX, e.clientY]
    else start = undefined
    unhover()
  }
  canvas.onpointercancel = () => {
    start = undefined
  }
  canvas.onpointerup = (e) => {
    if (!active && start && Math.hypot(start[0] - e.clientX, start[1] - e.clientY) < 5) {
      if (!skyline && itinerary?.track && itinerary.jump && daily.group.visible) {
        const rect = canvas.getBoundingClientRect()
        const project = ([x, z]: Point): [number, number, number] => {
          const v = new T.Vector4(x, 3, z, 1)
            .applyMatrix4(camera.matrixWorldInverse)
            .applyMatrix4(camera.projectionMatrix)
          return [((1 + v.x / v.w) * rect.width) / 2, ((1 - v.y / v.w) * rect.height) / 2, v.w]
        }
        const x = e.clientX - rect.left,
          y = e.clientY - rect.top,
          radius = e.pointerType === 'touch' ? 14 : 8
        const hit =
          nearestTransfer(itinerary.track, project, x, y, radius) ??
          nearestOnRoute(itinerary.track, project, x, y, radius)
        if (hit) {
          start = undefined
          itinerary.jump(hit)
          return
        }
      }
      const b = pick(e.clientX, e.clientY)
      if (b && skyline) mode(-1, true, true)
      if (b || !skyline) onPick(b)
    }
    start = undefined
  }
  canvas.onpointermove = (e) => {
    // A drag that ends near its starting point is still a drag. In
    // particular, lifting one finger after a pinch must never select a pin.
    if (e.buttons && (!start || Math.hypot(start[0] - e.clientX, start[1] - e.clientY) >= 5)) {
      start = undefined
      navigated = true
    }
    if (active || !controls.enabled || e.buttons || e.pointerType !== 'mouse') return
    const b = pick(e.clientX, e.clientY)
    canvas.style.cursor = b ? 'pointer' : 'grab'
    if (hover !== (b?.id ?? '')) {
      hover = b?.id || ''
      model.highlight(hover, false)
    }
  }
  canvas.onpointerleave = unhover
  controls.addEventListener('start', () => {
    wake()
    following = false
    transition?.kill()
  })
  canvas.onkeydown = (e) => {
    if (active || !controls.enabled) return
    if (e.key === '+' || e.key === '=') zoom(0.8)
    if (e.key === '-') zoom(1.25)
    if (!e.key.startsWith('Arrow')) return
    following = false
    e.preventDefault()
    transition?.kill()
    const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
    const dz = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
    const theta = controls.getAzimuthalAngle()
    const target = controls.target.clone()
    if (!e.shiftKey && !skyline)
      target.add(
        new T.Vector3(dx, 0, dz)
          .applyAxisAngle(new T.Vector3(0, 1, 0), theta)
          .multiplyScalar(controls.getDistance() * 0.05),
      )
    setCamera(
      target,
      controls.getDistance(),
      controls.getPolarAngle() + 0.1 * dz * Number(e.shiftKey || skyline),
      theta + dx * 0.13 * Number(e.shiftKey || skyline),
    )
  }
  let tourStop = -1
  function syncTour() {
    const t = clock.t,
      { loc, i, p } = atTime(t)
    route.tracker.position.copy(loc)
    const idx = p > 0.76 && i < 3 ? i + 1 : i
    if (idx !== tourStop) {
      model.highlight(stops[idx].id, true)
      tourStop = idx
    }
    const smooth = Math.min(1, t / 1.6)
    const anchor = (n: number) => {
      const top = crown(stops[n])
      return vector(top.volume.anchor, top.value * 0.45)
    }
    const mid = anchor(i).lerp(anchor(Math.min(i + 1, 3)), T.MathUtils.smoothstep(p, 0.25, 0.91))
    const fixed = reduced.matches
    const eye = fixed ? 0 : smooth * smooth * (3 - 2 * smooth)
    const follow = new T.Vector3()
    // Filter the camera path over a short distance so direction changes at street corners stay gentle.
    follow
      .copy(loc)
      .add(atTime(Math.max(0, t - 0.45)).loc)
      .add(atTime(Math.min(duration, t + 0.45)).loc)
      .multiplyScalar(1 / 3)
    const near = 1 - T.MathUtils.smoothstep(loc.distanceTo(new T.Vector3(mid.x, 3, mid.z)), 40, 110)
    follow.y = 26
    follow.lerp(mid, 0.6 * near)
    const aim = center().lerp(follow, eye)
    const r = T.MathUtils.lerp(dist(), mobile() ? 650 : 588, eye)
    setCamera(
      aim,
      r,
      T.MathUtils.lerp(mapTilt, 0.695 + 0.13 * Math.cos(t * 0.36), eye),
      azimuth() + eye * (0.4 * Math.sin(t * 0.25) - 0.17),
    )
    route.tracker.scale.setScalar(r / 110)
    onTime({ playing: !!tour && !tour.paused() && t < duration, seconds: t, stop: idx })
  }
  function preview() {
    active = true
    camera.fov = 37
    controls.maxPolarAngle = 1.32
    transition?.kill()
    tour?.kill()
    unhover()
    controls.enabled = false
    route.group.visible = true
    route.tracker.visible = true
    clock.t = 0
    tourStop = -1
    frame()
    tour = gsap.to(clock, {
      t: duration,
      ease: 'none',
      duration,
      onUpdate: syncTour,
      onComplete: syncTour,
    })
    syncTour()
  }
  function exit() {
    tour?.kill()
    active = false
    controls.enabled = true
    route.tracker.visible = false
    model.highlight(selected, true)
    frame()
    home()
    onTime()
  }
  function seek(stop: number) {
    tour?.time(times[clamp(stop, 0, times.length - 1)])
    syncTour()
  }
  function pause() {
    if (!tour) return
    if (clock.t >= duration) tour.restart()
    else tour.paused(!tour.paused())
    syncTour()
  }
  let prevMobile = mobile()
  const observer = new ResizeObserver(() => {
    if (highQuality && renderer.getPixelRatio() !== resolution()) renderer.setPixelRatio(resolution())
    frame()
    if (prevMobile !== mobile() && !active && !selected) mode(skyline ? vantage : -1, false)
    prevMobile = mobile()
  })
  observer.observe(host)
  const metrics = {
    camera: { x: 0, z: 0, range: 0, theta: 0, tilt: 0 },
    walking: walkStats,
    details: model.detail.stats,
    neighborhoods: model.neighborhoods.stats,
    overview: model.neighborhoods.regions.stats,
    citywide: model.regional.stats,
    routePoint: [] as number[],
    routePixels: [] as number[],
    fps: 0,
    init: 0,
    triangles: 0,
    calls: 0,
    markers: [] as number[][],
    frames: 0,
  }
  let shadowRevision = 0
  function shadowFocus(x: number, z: number) {
    const center = sun.target.position
    if (center.x === x && center.z === z) return
    sun.position.sub(center)
    center.set(x, 0, z)
    sun.position.add(center)
    renderer.shadowMap.needsUpdate = true
  }
  let startMs = 0
  let previousFrame = 0,
    slow = 0,
    fast = 0
  function adapt(time: number) {
    const elapsed = time - previousFrame
    previousFrame = time
    if (!highQuality || !mobile() || document.hidden || elapsed > 500 || elapsed < 1) {
      slow = fast = 0
      return
    }
    // Hysteresis keeps the drawing buffer stable during tile bursts and gestures.
    slow = elapsed > 42 ? slow + 1 : Math.max(0, slow - 2)
    fast = elapsed < 21 ? fast + 1 : 0
    if (!adaptive && slow >= 14 && renderer.getPixelRatio() > 1) adaptive = true
    else if (adaptive && fast >= 240) adaptive = false
    else return
    slow = fast = 0
    renderer.setPixelRatio(resolution())
  }
  function draw(time: number) {
    const idle = mobile() && !active && !transition?.isActive() && time - lastActivity > 3000
    if (document.hidden || (idle && time - previousFrame < (reduced.matches || adaptive ? 120 : 65))) {
      frameId = requestAnimationFrame(draw)
      return
    }
    if (idle) previousFrame = time
    else adapt(time)
    const d = controls.target.clone()
    if (!following) controls.target.clamp(minPivot, maxPivot)
    camera.position.sub(d.sub(controls.target))
    controls.update()
    const range = controls.getDistance()
    metrics.camera.x = controls.target.x
    metrics.camera.z = controls.target.z
    metrics.camera.range = range
    metrics.camera.theta = controls.getAzimuthalAngle()
    metrics.camera.tilt = controls.getPolarAngle()
    // Ease the orbit pivot back to the streets on zoom-in. A selected building
    // always keeps its own focus point, including after wheel or pinch input.
    if (!skyline && !active && overview && controls.enabled) {
      const lift = overviewHeight(range) - controls.target.y
      controls.target.y += lift
      camera.position.y += lift
    }
    const wide = skyline ? 0 : T.MathUtils.smoothstep(range, 700, 1380)
    const horizon = mobile() && !planning && !folded && !active ? 0.27 : 0.395
    atmosphere.frame(camera, controls.getAzimuthalAngle() - azimuth() + Math.PI / 2, horizon, wide)
    fog.near = skyline ? range * 0.64 : Math.max(range * 0.82, range - 188)
    fog.far = fog.near + (skyline ? 890 : 705 + wide * 460)
    const near =
      citywide && !skyline
        ? Math.max(2, Math.min(range * 0.24, Math.max(2, camera.position.y * 0.48)))
        : 2
    if (camera.near !== near) {
      camera.near = near
      camera.updateProjectionMatrix()
    }
    if (citywide && range > 3000 && !skyline) {
      fog.near = range * 0.92
      fog.far = Math.max(fog.far, range * 1.62)
    }
    model.regional.update(
      [controls.target.x, controls.target.z],
      skyline ? Infinity : range,
      tracked,
      ahead,
    )
    if (!reduced.matches) model.clock.value = time * 0.0005
    model.neighborhoods.regions.update(
      [controls.target.x, controls.target.z],
      skyline ? Infinity : range,
      tracked,
      ahead,
    )
    model.populate([controls.target.x, controls.target.z], skyline ? Infinity : range)
    model.neighborhoods.update(
      [controls.target.x, controls.target.z],
      skyline ? Infinity : range,
      tracked,
      ahead,
    )
    model.neighborhoods.cull(camera, fog.far)
    // Refresh the cached shadow once after a group of tile changes.
    if (highQuality) {
      if (skyline) shadowFocus(0, 0)
      else if (
        range < 1800 &&
        Math.hypot(
          controls.target.x - sun.target.position.x,
          controls.target.z - sun.target.position.z,
        ) > 510
      )
        shadowFocus(Math.round(controls.target.x / 480) * 480, Math.round(controls.target.z / 480) * 480)
    }
    const revision = metrics.overview.loaded + metrics.neighborhoods.loaded + metrics.citywide.loaded
    if (shadowRevision !== revision && !metrics.overview.loading && !metrics.neighborhoods.loading) {
      shadowRevision = revision
      renderer.shadowMap.needsUpdate = true
    }
    model.detail.update(
      [controls.target.x, controls.target.z],
      skyline ? Infinity : range,
      tracked,
      ahead,
    )
    daily.frame(range, host.clientHeight, renderer.getPixelRatio(), reduced.matches ? 0 : time)
    if (tracked && daily.group.visible) {
      daily.cursor.scale.setScalar(Math.max(2, (range * 6) / host.clientHeight))
      camera.updateMatrixWorld()
      const ndc = daily.cursor.position.clone().project(camera)
      metrics.routePoint = tracked
      metrics.routePixels = [((1 + ndc.x) * host.clientWidth) / 2, ((1 - ndc.y) * host.clientHeight) / 2]
    } else if (metrics.routePoint.length) {
      metrics.routePoint = []
      metrics.routePixels = []
    }
    renderer.render(scene, camera)
    if (!first) {
      const opening = document.getElementById('opening')
      if (opening) {
        opening.classList.add('loaded')
        window.setTimeout(() => opening.remove(), 360)
      }
      first = time
      startMs = time
      metrics.init = performance.now()
      metrics.calls = renderer.info.render.calls
      metrics.triangles = renderer.info.render.triangles
    }
    metrics.calls = renderer.info.render.calls
    metrics.triangles = renderer.info.render.triangles
    metrics.frames++
    if (++frames >= 60) {
      metrics.fps = (frames * 1000) / (time - startMs)
      frames = 0
      startMs = time
    }
    const compass = document.getElementById('north')
    if (compass) compass.style.transform = 'rotate(' + controls.getAzimuthalAngle() + 'rad)'
    const used: number[][] = []
    const positions = pins.map(({ point, alt }) => {
      const p = vector(point, alt).project(camera)
      return {
        x: ((p.x + 1) * host.clientWidth) / 2,
        y: ((1 - p.y) * host.clientHeight) / 2,
        z: p.z,
      }
    })
    const radius = mobile() ? 15 : 17
    // Include the map toolbar in marker placement. Read its bounds once
    // before moving pins, including after viewport and bottom sheet changes.
    const dock =
      itinerary && mobile() && positions.length
        ? document.querySelector('aside')?.getBoundingClientRect()
        : undefined
    metrics.markers = positions.map(({ x, y, z }, index) => {
      const el = document.getElementById('marker-' + pins[index].key)
      if (el) {
        let dx = 0,
          dy = 0
        const collides = (half: number) =>
          (!!dock &&
            dock.width > 0 &&
            x + dx + half + 4 > dock.left &&
            x + dx - half < dock.right &&
            y + dy > dock.top &&
            y + dy - 2 * radius < dock.bottom) ||
          used.some(
            ([a, b, r]) =>
              Math.abs(x + dx - a) < r + half + 5 && Math.abs(y + dy - b) < (mobile() ? 34 : 41),
          )
        const half = el.classList.contains('other')
          ? 127
          : Math.min(122, 40 + (el.textContent?.length || 12) * 3.45)
        const edge = !mobile() && !folded && !active ? 383 : 0
        // Reserve a spot for a nearby stop before fitting its neighbour's full name.
        const closePair =
          !mobile() &&
          !el.classList.contains('other') &&
          positions.some(
            (p, i) => i > index && Math.abs(x - p.x) < half + radius + 5 && Math.abs(y - p.y) < 41,
          )
        const compact =
          mobile() || closePair || collides(half) || x < edge + half || x > innerWidth - half
        if (itinerary && collides(radius)) {
          // Keep the true anchor with a thin leader for nearby stops.
          const step = mobile() ? 36 : 43
          for (const [u, v] of [
            [-1, 0],
            [1, 0],
            [-1, -1],
            [1, -1],
            [0, -1],
            [-2, 0],
            [2, 0],
            [0, -2],
            [0, -3],
            [0, 1],
            [-1, 1],
            [1, 1],
            [-2, -1],
            [2, -1],
            [-2, -2],
            [2, -2],
            [0, 2],
          ]) {
            const left = x + u * step
            if (
              y + v * step < 87 ||
              y + v * step > host.clientHeight - 8 ||
              left < edge + 18 ||
              left > innerWidth - 24
            )
              continue
            dx = u * step
            dy = v * step
            if (!collides(radius)) break
          }
        }
        const visible =
          z < 1 &&
          z > -1 &&
          x > 15 &&
          x < innerWidth - 15 &&
          y > 48 &&
          y < innerHeight + 25 &&
          !collides(radius)
        el.hidden = !visible
        if (visible) {
          el.classList.toggle('mini', compact)
          if (dx || dy) {
            el.style.setProperty('--leader', Math.hypot(dx, dy) + 'px')
            el.style.setProperty('--angle', Math.atan2(dx, -dy) + 'rad')
          } else if (el.style.getPropertyValue('--leader')) {
            el.style.removeProperty('--leader')
            el.style.removeProperty('--angle')
          }
          el.style.transform =
            'translate(' + Math.round(x + dx) + 'px,' + Math.round(y + dy) + 'px) translate(-50%,-100%)'
          used.push([x + dx, y + dy, compact ? radius : half])
        }
      }
      return [x, y]
    })
    frameId = requestAnimationFrame(draw)
  }
  frameId = requestAnimationFrame(draw)
  Object.assign(window, { metrics })
  return {
    home,
    neighborhood(point: Point) {
      if (active || skyline) return
      following = false
      selected = ''
      overview = false
      model.highlight(undefined, true)
      controls.enableDamping = false
      controls.update()
      controls.enableDamping = true
      move(vector(point, 35), mobile() ? 850 : 1010, 0.7, 0.18, false)
    },
    trace,
    focus,
    timeOfDay,
    mode,
    preview,
    exit,
    pause,
    seek,
    zoom,
    orient() {
      move(controls.target.clone(), controls.getDistance(), controls.getPolarAngle(), 0)
    },
    layout(closed: boolean, markers: Marker[], walk: boolean, planner = false, layer?: TripLayer) {
      // Keep the user's framing when a slow walk finishes for the same stops.
      const sameStops =
        itinerary &&
        layer &&
        itinerary.ids.length === layer.ids.length &&
        itinerary.ids.every((id, i) => id === layer.ids[i])
      const refit = layer && layer.paths !== itinerary?.paths && !(sameStops && navigated)
      itinerary = layer
      planning = planner
      pins = markers
      folded = closed
      route.group.visible = !skyline && ((!layer && walk) || active)
      daily.update(skyline || active ? undefined : layer)
      frame()
      if (refit && !skyline && !selected) home()
    },
    quality(high: boolean) {
      renderer.setPixelRatio(high ? resolution() : 0.85)
      highQuality = high
      model.reflections(skyline && high)
      sun.castShadow = high
      renderer.shadowMap.needsUpdate = true
      frame()
    },
    dispose() {
      controls.removeEventListener('change', wake)
      cancelAnimationFrame(frameId)
      tour?.kill()
      transition?.kill()
      observer.disconnect()
      canvas.removeEventListener('touchstart', ownCanvasGesture)
      canvas.removeEventListener('pointerdown', beforeTouch, true)
      controls.dispose()
      model.dispose()
      scene.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.LineSegments || o instanceof T.Points) {
          o.geometry.dispose()
          for (const m of [o.material].flat()) m.dispose()
          if (o instanceof T.InstancedMesh) o.dispose()
        }
      })
      sun.shadow.dispose()
      renderer.dispose()
      canvas.remove()
    },
  }
}
