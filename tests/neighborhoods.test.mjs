import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tileAt, tileStream, wantedTiles } from '../src/tileStream.ts'
import { buildings, city, local, neighborhoods } from '../src/district.ts'
import { walkingLeg } from '../src/pedestrian.ts'
import { getItem } from '../src/discovery.ts'

test('all selectable buildings have one owner and verifiable detail inside their cell', () => {
  const seen = new Set(city.buildings.map((b) => b.id))
  assert.equal(neighborhoods.sha256, city.sha256)
  const dir = 'public/riverglass-tiles/'
  const records = Object.values(neighborhoods.tiles)
  assert.equal(records.length, 171)
  assert.deepEqual(readdirSync(dir).sort(), records.map((r) => r.file).sort())
  for (const [key, { file, bytes, boxes }] of Object.entries(neighborhoods.tiles)) {
    const buffer = readFileSync(dir + file)
    assert.equal(
      file,
      key + '-' + createHash('sha256').update(buffer).digest('hex').slice(0, 16) + '.json',
    )
    assert.equal(bytes, buffer.length)
    assert.ok(bytes < 256 * 1024)
    const tile = JSON.parse(buffer)
    assert.ok(tile.paths.length % 4 === 0 && tile.paths.every(Number.isFinite))
    assert.equal(tile.buildings.length, boxes.length)
    tile.buildings.forEach(([id, rings], i) => {
      assert.equal(boxes[i][0], id)
      assert.ok(!seen.has(id))
      seen.add(id)
      const b = buildings.get(id)
      assert.ok(getItem(id) && rings.length > 0)
      assert.equal(tileAt(local(b.center), neighborhoods.size), key)
    })
  }
  assert.equal(seen.size, buildings.size)
})

test('an advance across Chicago stays routable without loading any tile', () => {
  const leg = walkingLeg('relation/20437366', 'node/153361299')
  assert.ok(leg.meters > 3500 && leg.meters < 7500)
  const cells = new Set(leg.points.map((p) => tileAt(local(p), 600)))
  assert.ok(cells.size >= 7)
  assert.equal(wantedTiles(neighborhoods.tiles, 600, [0, 0], Infinity).length, 0)
  const at = local(leg.points.at(-1))
  const ahead = local(leg.points[0])
  const wanted = wantedTiles(neighborhoods.tiles, 600, [0, 0], 500, at, ahead)
  assert.equal(wanted[0], tileAt(at, 600))
  assert.equal(wanted[1], tileAt(ahead, 600))
})
test('late requests, failures, cancellation and eviction preserve the newest view', async () => {
  const sources = {},
    requests = [],
    shown = [],
    disposed = []
  for (let i = 0; i < 8; i += 2) sources[i + '_0'] = { file: String(i) }
  const stream = tileStream(
    sources,
    600,
    (file, signal) => new Promise((resolve, reject) => requests.push({ signal, file, resolve, reject })),
    (key) => ({ step: () => true, show: () => shown.push(key), dispose: () => disposed.push(key) }),
    1,
  )
  const jump = (i) => stream.update([i * 600 + 300, 300], 300)
  const flush = () => new Promise((resolve) => setImmediate(resolve))
  jump(0)
  jump(2)
  assert.ok(requests[0].signal.aborted)
  requests[1].resolve({})
  await flush()
  jump(2)
  requests[0].resolve({})
  await flush()
  jump(2)
  assert.deepEqual(shown, ['2_0'])
  jump(4)
  requests[2].reject(Error('missing'))
  await flush()
  jump(4)
  assert.equal(requests.length, 3)
  assert.equal(stream.stats.failed, 1)
  jump(6)
  requests[3].resolve({})
  await flush()
  jump(6)
  assert.equal(stream.stats.resident, 1)
  assert.deepEqual(disposed, ['2_0'])
  assert.deepEqual(stream.stats.ready, ['6_0'])
  stream.dispose()
  assert.deepEqual(disposed, ['2_0', '6_0'])
})
test('moving the camera discards partial geometry and never admits a third simultaneous fetch', async () => {
  const sources = Object.fromEntries(['0_0', '1_0', '0_1', '1_1', '8_8'].map((k) => [k, { file: k }]))
  const cleanup = []
  const stream = tileStream(
    sources,
    600,
    async (file) => file,
    (key) => ({
      step: () => false,
      show: () => assert.fail('partial tile'),
      dispose: () => cleanup.push(key),
    }),
  )
  stream.update([595, 595], 550)
  assert.equal(stream.stats.loading, 2)
  await new Promise((resolve) => setImmediate(resolve))
  stream.update([4950, 4950], 550)
  assert.equal(cleanup.length, 2)
  assert.equal(stream.stats.loading, 1)
  stream.dispose()
  assert.equal(stream.stats.loading, 0)
})
