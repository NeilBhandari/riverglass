import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { city, local, neighborhoods, expandDirectory } from '../src/district.ts'
import { overviewAt, wantedOverview } from '../src/overview.ts'
import { overviewAssets, compactDirectory } from '../scripts/overview-assets.mjs'

const { city: base, directory, files, index, embedded } = overviewAssets(true)
const parts = [...files].map(([file, bytes]) => ({ file, bytes, ...JSON.parse(gunzipSync(bytes)) }))

test('opening geometry and compressed sections retain every building and lookup record once', () => {
  assert.equal(index.size, 1200)
  assert.equal(files.size, 52)
  assert.equal(index.sections['0_0'], undefined)
  assert.ok(base.buildings.filter((b) => b.rings.length).length < city.buildings.length * 0.6)
  assert.deepEqual(base.places, city.places)
  assert.deepEqual(directory.links, neighborhoods.links)
  assert.deepEqual(expandDirectory(JSON.parse(JSON.stringify(compactDirectory(directory)))), directory)
  const buildings = new Map(base.buildings.map((b) => [b.id, structuredClone(b)]))
  const shapes = Object.fromEntries(
    Object.entries(directory.tiles).map(([k, t]) => [k, [...t.silhouette]]),
  )
  for (const { key, bytes, file, blocks, infill } of parts) {
    assert.equal(index.sections[key].file, file)
    assert.equal(index.sections[key].bytes, bytes.length)
    assert.ok(bytes.length < 128 * 1024)
    assert.equal(
      file,
      key + '-' + createHash('sha256').update(bytes).digest('hex').slice(0, 16) + '.bin',
    )
    assert.deepEqual(Buffer.from(embedded[file], 'base64'), bytes)
    for (const [id, rings] of infill) {
      const record = buildings.get(id)
      assert.equal(record.rings.length, 0)
      assert.equal(overviewAt(local(record.center), index.size), key)
      record.rings = rings
    }
    for (const [k, extra] of Object.entries(blocks)) {
      const [i, j] = k.split('_').map(Number)
      assert.equal(overviewAt([(i + 0.5) * 600, (j + 0.5) * 600], 1200), key)
      shapes[k].push(...extra)
    }
  }
  assert.deepEqual([...buildings.values()], city.buildings)
  for (const [k, t] of Object.entries(neighborhoods.tiles)) {
    const boxes = shapes[k]
      .sort((a, b) => a[0] - b[0])
      .map(([i, ...transform]) => [...directory.tiles[k].boxes[i], ...transform])
    assert.deepEqual(boxes, t.boxes)
  }
})
test('every street segment survives seams with its width, direction and bridge flag', () => {
  const sorted = (rows) => rows.map((r) => JSON.stringify(r)).sort()
  const segments = (roads) =>
    roads.flatMap(([type, width, bridge, line]) =>
      line.slice(1).map((point, i) => [type, width, bridge, line[i], point]),
    )
  assert.deepEqual(
    sorted(segments([base, ...parts].flatMap((p) => p.roads))),
    sorted(segments(city.roads)),
  )
  for (const k of ['greens', 'trees'])
    assert.deepEqual(sorted([base, ...parts].flatMap((p) => p[k])), sorted(city[k]))
  assert.deepEqual(base.water, city.water)
  assert.deepEqual(base.bridges, city.bridges)
  const mostTrees = parts
    .map((p) => p.trees.length)
    .sort((a, b) => b - a)
    .slice(0, 8)
    .reduce((n, b) => n + b, base.trees.length)
  assert.ok(index.treeCapacity >= mostTrees)
})
test('the opening skyline issues no overview reads and route landings get priority', () => {
  const { sections, size } = index
  assert.deepEqual(wantedOverview(sections, size, [0, 44], Infinity), [])
  assert.equal(overviewAt([-600, 599.99], size), '0_0')
  assert.equal(overviewAt([-600.01, 600], size), '-1_1')
  const keys = wantedOverview(sections, size, [0, 0], 1800, [-3100, 100], [-2400, 150])
  assert.deepEqual(keys.slice(0, 2), ['-3_0', '-2_0'])
  assert.equal(new Set(keys).size, keys.length)
})
