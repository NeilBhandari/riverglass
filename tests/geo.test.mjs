import test from 'node:test'
import assert from 'node:assert/strict'
import { contains, extent, crown, associate } from '../src/geo.ts'
import { city, stops, local, world, buildings, placesByBuilding } from '../src/district.ts'
import { distance, hotels, results, storeSaved, readSaved } from '../src/discovery.ts'
import { atTime, duration, times, walk } from '../src/walk.ts'
test('local projection compared with WGS84 Geod.inv east/south reference vectors', () => {
  const reference = [
    [-102.77777, 383.55551],
    [73.53747, 108.75491],
    [93.77484, -106.85105],
    [227.84814, -181.49389],
  ]
  stops.forEach((b, i) => {
    const [x, z] = local(b.center)
    assert.ok(Math.hypot(x - reference[i][0], z - reference[i][1]) < 0.05)
  })
})
test('12,159 selectable buildings and downtown volumes round-trip', () => {
  assert.equal(buildings.size, 12159)
  assert.equal(city.buildings.length, 1318)
  for (const b of city.buildings) {
    assert.ok(b.rings.some((p) => contains(p, b.center)))
    for (const v of [b, ...b.parts]) {
      assert.ok(v.rings.some((p) => contains(p, v.anchor)))
      for (const p of v.rings.flat(2)) {
        const [x, y] = world(local(p))
        assert.ok(Math.abs(x - p[0]) + Math.abs(y - p[1]) < 1e-10)
      }
      const { base, top } = extent(b, v)
      assert.ok(base >= 0 && top > base)
      assert.ok(top <= crown(b).value)
    }
  }
})
test('OSM parts, raised bases, default heights and floor estimates are distinct', () => {
  assert.equal(crown(stops[2]).value, 133.5)
  assert.equal(crown(stops[2]).volume.id, 'way/686197567')
  assert.equal(crown(stops[3]).value, 141)
  assert.equal(crown(stops[0]).source, 'Estimated from floors')
  const marina = buildings.get('way/1177923716')
  assert.equal(extent(marina, marina).base, 10)
  assert.equal(crown(marina).value, 179.2)
  assert.equal(crown(buildings.get('way/153320979')).volume.id, 'way/686179137')
  assert.ok(city.buildings.some((b) => crown(b).source === 'Display default'))
})
test('courtyards are excluded, overlaps require explicit resolution', () => {
  const polygon = [
    [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ],
    [
      [4, 4],
      [5, 4],
      [5, 5],
      [4, 5],
    ],
  ]
  assert.equal(contains(polygon, [4.5, 4.5]), false)
  const candidates = ['a', 'b'].map((id) => ({ id, rings: [polygon] }))
  const p = { id: 'p', point: [1, 2] }
  assert.equal(associate(p, candidates), undefined)
  assert.equal(associate(p, candidates, { p: 'b' }).id, 'b')
  assert.ok(placesByBuilding.get(stops[2].id).length > 1)
})
test('hotel inventory stays grounded, incomplete data remains missing', () => {
  assert.equal(hotels.length, 139)
  assert.equal(hotels.filter((i) => i.building).length, 136)
  assert.ok(
    hotels.every(
      (i) => !('price' in i) && (!i.place.site || new URL(i.place.site).protocol === 'https:'),
    ),
  )
  assert.equal(results('Wrigley Building')[0].id, stops[2].id)
  assert.equal(results('no such address qvlm').length, 0)
})
test('three Valhalla legs meet at their snapped entrances and agree with the measured length', () => {
  let meters = 0
  walk.legs.forEach((l, i) => {
    const start = l.points[0],
      end = l.points.at(-1)
    assert.ok(distance(start, walk.entrances[i].point) < 10)
    assert.ok(distance(end, walk.entrances[i + 1].point) < 10)
    if (i) assert.deepEqual(start, walk.legs[i - 1].points.at(-1))
    meters += l.points.reduce((s, x, k) => s + (k ? distance(l.points[k - 1], x) : 0), 0)
  })
  assert.ok(Math.abs(meters - walk.meters) < 3)
  assert.equal(walk.seconds, 696)
})
test('animated positions stay continuous across leg boundaries', () => {
  for (let i = 1; i < times.length; i++) {
    assert.ok(atTime(times[i] - 0.001).loc.distanceTo(atTime(times[i]).loc) < 0.01)
  }
  assert.equal(atTime(duration).i, 3)
})
test('storage rejects bad JSON and orphaned IDs', () => {
  let data = 'not JSON'
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: () => data,
      setItem: (_, s) => {
        data = s
      },
    },
    configurable: true,
  })
  assert.deepEqual(readSaved(), [])
  assert.equal(storeSaved([stops[0].id, stops[0].id, 'nope']), true)
  assert.deepEqual(readSaved(), [stops[0].id])
  delete globalThis.localStorage
})
