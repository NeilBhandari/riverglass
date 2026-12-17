// Standalone reader for downloaded trips. No network or browser storage.
const $ = (id) => document.getElementById(id)
const canvas = document.querySelector('canvas'),
  ctx = canvas.getContext('2d')
const parse = (node) => JSON.parse(node.textContent)
const pages = Array.from(document.querySelectorAll('.journey'))
const roads = Array.from(document.querySelectorAll('.streets')).flatMap(parse)
const { raster, partial } = parse(document.querySelector('.mapData'))
const map = new Image()
let data,
  cx = 0,
  cy = 0,
  range = 1000,
  marker,
  drag,
  scale
const size = () => [canvas.clientWidth, canvas.clientHeight]
const project = ([x, y]) => [
  (x - cx) * scale + canvas.clientWidth / 2,
  (y - cy) * scale + canvas.clientHeight / 2,
]
function path(points, color, width, dash = []) {
  ctx.beginPath()
  for (const p of points) ctx.lineTo(...project(p))
  ctx.setLineDash(dash)
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.stroke()
}
function draw() {
  const [w, h] = size()
  const ratio = Math.min(2, devicePixelRatio || 1)
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio)
    canvas.height = Math.round(h * ratio)
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.fillStyle = '#e3e9e4'
  ctx.fillRect(0, 0, w, h)
  ctx.lineCap = 'round'
  scale = Math.min(w, h) / range
  if (map.naturalWidth) ctx.drawImage(map, ...project([-34000, -18000]), 49152 * scale, 49152 * scale)
  if (range < 5500)
    for (const line of roads) path(line, '#ffffffc9', Math.min(8, Math.max(1, scale * 7)))
  for (const leg of data.legs)
    for (const part of leg.parts) {
      const line = leg.points.slice(part.start, part.end + 1)
      const dots = part.kind === 'walk' ? [0.2, 8] : []
      path(line, 'white', 8, dots)
      path(line, part.color, 4, dots)
    }
  ctx.setLineDash([])
  ctx.font = 'bold 12px system-ui'
  ctx.textAlign = 'center'
  data.rows.forEach((r, i) => {
    if (!r.pos) return
    const [x, y] = project(r.pos)
    ctx.beginPath()
    ctx.arc(x, y, 12, 0, Math.PI * 2)
    ctx.fillStyle = '#184ec2'
    ctx.fill()
    ctx.strokeStyle = 'white'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.fillStyle = 'white'
    ctx.fillText(String(i + 1), x, y + 4)
  })
  if (marker) {
    ctx.beginPath()
    ctx.arc(...project(marker), 9, 0, Math.PI * 2)
    ctx.fillStyle = '#f47740'
    ctx.fill()
    ctx.strokeStyle = 'white'
    ctx.lineWidth = 3
    ctx.stroke()
  }
}
function fit(points) {
  if (!points.length) return
  let x = Infinity,
    y = Infinity,
    u = -Infinity,
    v = -Infinity
  for (const [a, b] of points) {
    x = Math.min(x, a)
    y = Math.min(y, b)
    u = Math.max(u, a)
    v = Math.max(v, b)
  }
  cx = (x + u) / 2
  cy = (y + v) / 2
  range = Math.max(520, 1.34 * Math.max(u - x, v - y))
  marker = points.length === 1 ? points[0] : null
  draw()
}
function all() {
  const points = data.rows
    .flatMap((r) => (r.pos ? [r.pos] : []))
    .concat(data.legs.flatMap((l) => l.points))
  fit(
    points.length
      ? points
      : [
          [-33000, -17000],
          [14000, 30000],
        ],
  )
}
function add(parent, tag, text = '', points) {
  const el = document.createElement(tag)
  el.textContent = text
  if (points)
    el.onclick = () => {
      document.querySelector('[aria-pressed]')?.removeAttribute('aria-pressed')
      el.setAttribute('aria-pressed', 'true')
      fit(points)
    }
  parent.append(el)
  return el
}
function choose() {
  data = parse(pages[$('days').selectedIndex])
  const main = document.querySelector('main')
  main.replaceChildren()
  add(
    main,
    'h3',
    data.report.minutes + ' min mapped travel · ' + data.report.walkingMinutes + ' min walking',
  )
  add(
    main,
    'p',
    'Tap a stop or route section to jump. Drag to explore.' +
      (partial ? ' Limited street detail in some areas.' : ''),
  )
  data.report.issues.forEach((issue) => add(main, 'p', issue))
  data.rows.forEach((r, i) => {
    const leg = data.legs.find((l) => l.slot === i - Number(data.hotel))
    if (leg) {
      const a = add(main, 'article')
      add(a, 'button', leg.minutes + ' min · See route', leg.points)
      if (leg.service) add(a, 'p', leg.service)
      leg.parts.forEach(
        (s) =>
          (add(a, 'button', s.title, [leg.points[s.start]]).style.borderLeft = '4px solid ' + s.color),
      )
      if (leg.marks?.length) {
        const list = add(a, 'details')
        add(list, 'summary', 'Stations and transfers')
        leg.marks.forEach((m) => add(list, 'button', m.title, [leg.points[m.index]]))
      }
    }
    const item = add(main, 'section')
    add(item, r.pos ? 'button' : 'h3', i + 1 + ' · ' + r.title, r.pos ? [r.pos] : null)
    add(item, 'p', r.detail)
  })
  all()
}
for (const node of pages) add($('days'), 'option', 'Day ' + node.dataset.day)
$('days').onchange = choose
$('in').onclick = () => {
  range = Math.max(90, range / 1.7)
  draw()
}
$('out').onclick = () => {
  range = Math.min(80000, range * 1.7)
  draw()
}
$('all').onclick = all
canvas.onpointerdown = (e) => {
  canvas.setPointerCapture(e.pointerId)
  drag = [e.clientX, e.clientY, cx, cy]
}
canvas.onpointermove = (e) => {
  if (!drag) return
  cx = drag[2] - (e.clientX - drag[0]) / scale
  cy = drag[3] - (e.clientY - drag[1]) / scale
  draw()
}
canvas.onlostpointercapture = () => {
  drag = null
}
window.addEventListener('resize', draw)
choose()
if (raster) {
  map.onload = draw
  map.src = raster
}
