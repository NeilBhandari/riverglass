import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { walkAssets } from '../scripts/walk-assets.mjs'
import { walkEngine } from '../src/walkEngine.ts'
import { walkingLeg } from '../src/pedestrian.ts'
import streets from '../src/data/streets.json' with { type: 'json' }
import table from '../src/data/pedestrian.json' with { type: 'json' }

const { index, files, embedded } = walkAssets(true)
const across = ['relation/20437366', 'node/153361299']
const short = ['way/380868216', 'way/137060274']
const signal = new AbortController().signal
const unpack = (name) => JSON.parse(gunzipSync(files.get(name)))

test('offline and hosted routing assets carry every edge, light, border and downtown row', () => {
  assert.equal(files.size, index.rows.length + index.cells.length)
  for (const [name, data] of files) {
    assert.ok(data.length < 100 * 1024)
    assert.ok(name.endsWith(createHash('sha256').update(data).digest('hex').slice(0, 16) + '.bin'))
    assert.deepEqual(Buffer.from(embedded[name], 'base64'), data)
  }
  assert.deepEqual(index.rows.flatMap(unpack), table.rows)
  assert.deepEqual(index.ids, table.ids)
  const sections = index.cells.map(unpack)
  const next = sections.map(() => 0),
    edges = sections.map(() => 0)
  // Reconstruct node numbering in source order, including co-located nodes.
  const ids = []
  for (let i = 0; i < streets.points.length; i += 2) {
    const x = streets.points[i],
      y = streets.points[i + 1]
    const b = sections.findIndex(
      ({ points }, k) => points[next[k] * 2] === x && points[next[k] * 2 + 1] === y,
    )
    assert.ok(b >= 0)
    ids.push(b * 65536 + next[b]++)
  }
  const lights = new Set(streets.signals.map((i) => ids[i]))
  for (const [i, s] of sections.entries()) {
    assert.equal(next[i] * 2, s.points.length)
    assert.deepEqual(
      s.signals.map((n) => i * 65536 + n),
      [...lights].filter((n) => n >>> 16 === i),
    )
  }
  const borders = sections.map(() => new Map())
  for (let i = 0; i < streets.links.length; i += 3) {
    const from = ids[streets.links[i]],
      to = ids[streets.links[i + 1]],
      b = from >>> 16
    const offset = edges[b]
    const links = sections[b].links
    assert.equal(links[offset], from & 65535)
    assert.equal(links[offset + 1], to)
    assert.equal(links[offset + 2], streets.links[i + 2])
    edges[b] += 3
    if (to >>> 16 !== b) {
      const j = streets.links[i + 1]
      borders[b].set(to, [to, streets.points[j * 2], streets.points[j * 2 + 1], +lights.has(to)])
    }
  }
  for (const [i, s] of sections.entries()) {
    assert.equal(edges[i], s.links.length)
    assert.deepEqual([...borders[i].values()].flat(), s.border)
  }
  for (const [key, id] of Object.entries(streets.anchors)) assert.equal(index.anchors[key], ids[id])
  assert.ok(table.ids.every((id) => Object.hasOwn(index.anchors, id)))
})

test('local walks and downtown origins load independently, then hit the cache', async () => {
  const reads = []
  const engine = walkEngine(index, async (f) => {
    reads.push(f)
    return files.get(f)
  })
  assert.equal(await engine.route(['unknown', short[1]], signal), undefined)
  assert.equal((await engine.route([short[1], short[1]], signal)).meters, 0)
  assert.equal(reads.length, 0)
  assert.deepEqual(await engine.route(short, signal), walkingLeg(...short))
  assert.equal(reads.length, 2)
  assert.ok(reads.every((name) => index.cells.includes(name)))
  for (const pair of [[...short].reverse(), table.ids.slice(0, 2), table.ids.slice(2, 4)])
    assert.deepEqual(await engine.route(pair, signal), walkingLeg(...pair))
  assert.equal(new Set(reads).size, reads.length)
  assert.deepEqual(
    reads.filter((name) => index.rows.includes(name)),
    [index.rows[0]],
  )
})

test('section boundaries, eviction and reversed legs preserve the full router result', async () => {
  const engine = walkEngine(index, async (f) => files.get(f))
  const ids = Object.keys(index.anchors)
  const pairs = [across, [...across].reverse()]
  for (let k = 0; k < 72; k++)
    pairs.push([ids[(k * 367) % ids.length], ids[(k * 859 + 23) % ids.length]])
  for (let i = 0; i < table.ids.length; i += index.groupSize)
    pairs.push([table.ids[i], table.ids[(i + 51) % table.ids.length]])
  const first = await engine.route(across, signal)
  for (const pair of pairs) {
    assert.deepEqual(await engine.route(pair, signal), walkingLeg(...pair), pair.join(' to '))
    const { cells, groups, rows } = engine.stats()
    assert.ok(cells <= 8 && groups <= 4 && rows <= 12)
  }
  assert.deepEqual(engine.stats(), { cells: 8, groups: 4, rows: 12 })
  assert.deepEqual(first, walkingLeg(...across))
})

test('aborted, unavailable or invalid files do not replace walks or poison retries', async () => {
  let n = 0
  const local = table.ids.slice(0, 2)
  const engine = walkEngine(index, async (f) => {
    if (++n === 1) throw Error('Unavailable')
    return n === 2 ? new Uint8Array(5) : files.get(f)
  })
  await assert.rejects(engine.route(local, AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(n, 0)
  await assert.rejects(engine.route(local, signal), /Unavailable/)
  await assert.rejects(engine.route(local, signal))
  assert.equal(engine.stats().groups, 0)
  assert.deepEqual(await engine.route(local, signal), walkingLeg(...local))
})

test('Wicker Park to Chinatown overlaps section reads, reuses compressed cells and preserves the full footpath', async () => {
  let active = 0,
    peak = 0,
    bytes = 0
  const reads = []
  const engine = walkEngine(index, async (name) => {
    active++
    peak = Math.max(peak, active)
    await new Promise((resolve) => setImmediate(resolve))
    active--
    reads.push(name)
    const raw = files.get(name)
    bytes += raw.length
    return raw
  })
  const pair = ['node/353790529', 'node/153480529']
  for (const ids of [pair, pair.slice().reverse()]) {
    const route = await engine.route(ids, signal)
    assert.deepEqual(route, walkingLeg(...ids))
    assert.ok(route.meters > 8500 && route.meters < 9000)
    assert.ok(engine.stats().cells <= 8)
  }
  assert.equal(peak, 3)
  assert.ok(new Set(reads).size > 24)
  assert.ok(bytes < 1_500_000)
})
