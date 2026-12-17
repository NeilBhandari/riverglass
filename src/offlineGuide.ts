import { strFromU8, gunzipSync } from 'fflate'
import { citywide, readCity } from './cityData.ts'
import { city, local } from './district.ts'
import { overviewAt, overviewIndex, decodeOverview, loadOverview } from './overview.ts'
import type { City, Point } from './geo.ts'
import { getItem } from './discovery.ts'
import { clock, nameOf, type PlaceRef } from './itinerary.ts'
import { routeTrack } from './routeTrack.ts'
import type { DayReport, Today } from './tripCheck.ts'
import reader from './offlineReader.js?raw'
import shell from './offlineShell.html?raw'

const round = ([x, z]: Point) => [Math.round(x), Math.round(z)]
const locationOf = (s: PlaceRef) => (s.id ? round(local(getItem(s.id).point)) : null)
// Separate JSON islands keep the offline reader independent of account state.
// User text is never interpolated into executable code, URLs or markup.
function chunk(type: string, data: unknown, day?: number) {
  const meta = Number.isSafeInteger(day) ? ' data-day="' + day + '"' : ''
  return new Blob([
    '<script type="application/json" class="' + type + '"' + meta + '>',
    JSON.stringify(data).replaceAll('<', '\\u003c'),
    '\x3c/script>',
  ])
}
export function newBook() {
  return {
    abort: new AbortController(),
    pages: [] as Blob[],
    keys: new Set<string>(),
    roads: [] as Blob[],
    size: 0,
    partial: false,
  }
}
export type Book = ReturnType<typeof newBook>
function addRoads(book: Book, roads: City['roads']) {
  const data = roads.map((row) => row[3].map((p) => round(local(p))))
  book.roads.push(chunk('streets', data))
}
async function collect(book: Book, p: Point) {
  const signal = book.abort.signal
  signal.throwIfAborted()
  const k = overviewAt(p, 1200)
  if (book.keys.has(k)) return
  if (book.keys.size >= 32) {
    book.partial = true
    return
  }
  book.keys.add(k)
  try {
    const wide = overviewAt(p, overviewIndex?.size ?? 1200)
    const section = overviewIndex?.sections[wide]
    if (section && !book.keys.has('o' + wide)) {
      book.keys.add('o' + wide)
      addRoads(book, decodeOverview(wide, await loadOverview(section.file, signal)).roads)
    }
    const f = citywide?.sections[k]
    if (f) {
      const raw = await readCity(f[0], signal)
      if (raw.length !== f[1]) throw Error()
      const data = JSON.parse(strFromU8(gunzipSync(raw)))
      if (data.key !== k) throw Error()
      addRoads(book, data.roads)
    }
  } catch {
    signal.throwIfAborted()
    book.partial = true
  }
}
export async function addDay(book: Book, report: DayReport, today: Today) {
  const track = routeTrack(today)
  const rows = today.stops.map(({ time, stop, hours, warnings }) => ({
    title: nameOf(stop),
    pos: locationOf(stop),
    detail: [
      clock(time),
      stop.duration + ' min',
      stop.locked && 'Locked',
      stop.waitAfter && stop.waitAfter + ' min delay',
      hours || 'Hours unknown',
      ...warnings,
    ]
      .filter(Boolean)
      .join(' · '),
  }))
  if (today.end)
    rows.push({
      title: nameOf(today.end),
      pos: locationOf(today.end),
      detail: 'Stay · ' + (report.missing ? 'Check arrival' : clock(today.finish)),
    })
  const legs = track.map((l) => ({
    slot: l.slot,
    from: l.from,
    to: l.to,
    minutes: l.minutes,
    points: l.points.map(round),
    service: today.connections[l.slot]?.leg?.service,
    parts: l.sections.map((s) => ({
      start: s.start,
      end: s.end,
      color: s.color,
      kind: s.kind,
      title: s.ride
        ? s.ride.line +
          ' · ' +
          s.ride.board +
          ' · ' +
          s.ride.from +
          ' → ' +
          s.ride.to +
          ' · ' +
          s.ride.alight
        : s.label,
    })),
    marks: today.connections[l.slot]?.leg?.waypoints?.map((m) => ({ title: m.label, index: m.index })),
  }))
  if (today.start)
    rows.unshift({
      title: nameOf(today.start),
      pos: locationOf(today.start),
      detail: 'Start · ' + clock(today.timing.start),
    })
  const page = chunk('journey', { report, rows, legs, hotel: !!today.start }, report.day)
  book.size += page.size
  if (book.size > 12000000) throw Error('Choose one day')
  book.pages.push(page)
  for (const r of rows) if (r.pos) await collect(book, r.pos as Point)
  for (const l of track)
    for (const s of l.sections)
      if (s.ride) {
        await collect(book, l.points[s.start])
        await collect(book, l.points[s.end])
      }
}
export async function finishBook(book: Book) {
  addRoads(book, city.roads)
  let raster = ''
  if (citywide)
    try {
      const bytes = await readCity(citywide.backdrop, book.abort.signal)
      const data = await new Promise<string>((resolve, reject) => {
        const r = new FileReader()
        r.onload = () => resolve(String(r.result))
        r.onerror = reject
        r.readAsDataURL(new Blob([new Uint8Array(bytes)], { type: 'image/webp' }))
      })
      raster = data
    } catch {
      book.partial = true
    }
  book.abort.signal.throwIfAborted()
  const file = new Blob(
    [
      shell,
      ...book.pages,
      ...book.roads,
      chunk('mapData', { raster, partial: book.partial }),
      '\x3cscript>',
      reader,
      '\x3c/script></body></html>',
    ],
    { type: 'text/html;charset=utf-8' },
  )
  return URL.createObjectURL(file)
}
