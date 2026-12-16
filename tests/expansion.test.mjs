import assert from 'node:assert/strict'
import test from 'node:test'
import data from '../src/data/streets.json' with { type: 'json' }
import { city } from '../src/district.ts'
import { getItem, results, distance, hotels } from '../src/discovery.ts'
import { walkingLeg, coreIds, routedIds } from '../src/pedestrian.ts'
import { streetLeg } from '../src/streetRouting.ts'

const willis = 'way/380868216',
  tribune = 'way/150407241',
  bean = 'way/137060274',
  mart = 'way/28293211',
  museum = 'relation/1870546'
const point = (i) => [data.points[i * 2] / 1e7, data.points[i * 2 + 1] / 1e7]
const nodes = data.points.length / 2
test('street data uses the expanded extract and sorted directed edges', () => {
  assert.equal(data.sha256, city.sha256)
  assert.equal(nodes, 91965)
  const [west, south, east, north] = city.groundBounds
  // Every link is a straight segment. Both endpoints lie on the rectangular terrain.
  for (let i = 0; i < nodes; i++) {
    const [x, y] = point(i)
    assert.ok(x >= west && x <= east && y >= south && y <= north, 'off-map street node ' + i)
  }
  assert.equal(data.links.length, 220998 * 3)
  for (let e = 0; e < data.links.length; e += 3) {
    const from = data.links[e],
      to = data.links[e + 1]
    assert.ok(from >= 0 && from < nodes && to >= 0 && to < nodes && from !== to)
    assert.ok(e === 0 || from >= data.links[e - 3])
    assert.ok([100, 145, 165].includes(data.links[e + 2]))
  }
  assert.ok(data.signals.every((i) => i >= 0 && i < nodes))
})

test('all original stops, downtown landmarks and hotel listings have nearby connections', () => {
  assert.equal(routedIds.length, 4339)
  assert.deepEqual(new Set(routedIds), new Set(Object.keys(data.anchors)))
  for (const id of [...coreIds, ...hotels.map((h) => h.id)]) assert.ok(Object.hasOwn(data.anchors, id))
  for (const [id, i] of Object.entries(data.anchors)) {
    assert.ok(i >= 0 && i < nodes)
    const place = getItem(id)
    assert.ok(distance(place.point, point(i)) < 66, place.name)
  }
  assert.equal(results('The Bean')[0].id, bean)
  assert.equal(getItem(willis).name, 'Willis Tower')
  assert.equal(getItem(museum).name, 'The Art Institute of Chicago')
  assert.equal(getItem(mart).name, 'Merchandise Mart')
  assert.equal(getItem(tribune).name, 'Tribune Tower')
})

test('cross-river and Loop walks follow connected streets both ways', () => {
  const links = new Set()
  for (let e = 0; e < data.links.length; e += 3)
    links.add(point(data.links[e]) + '>' + point(data.links[e + 1]))
  // Reference lengths from local Valhalla pedestrian routing with ferries disabled.
  for (const [a, b, reference] of [
    [willis, tribune, 2275],
    [willis, bean, 1572],
    [mart, museum, 1928],
    ['node/5457071877', willis, 2085],
  ]) {
    for (const [start, end] of [
      [a, b],
      [b, a],
    ]) {
      const walk = walkingLeg(start, end)
      assert.equal(walk, streetLeg(start, end))
      assert.deepEqual(walk.points[0], point(data.anchors[start]))
      assert.deepEqual(walk.points.at(-1), point(data.anchors[end]))
      assert.ok(Math.abs(walk.meters / reference - 1) < 0.1)
      assert.ok(walk.minutes > 0)
      for (let i = 1; i < walk.points.length; i++)
        assert.ok(links.has(walk.points[i - 1] + '>' + walk.points[i]))
    }
  }
})
test('unmapped trips stay unconnected and shared street points need no travel', () => {
  assert.equal(walkingLeg(willis, 'outside'), undefined)
  const missing = city.places.filter((p) => !Object.hasOwn(data.anchors, p.id))
  assert.equal(missing.length, 17)
  for (const place of missing) assert.equal(walkingLeg(place.id, tribune), undefined)
  const neighbor = routedIds.find((id) =>
    routedIds.some((other) => other !== id && data.anchors[other] === data.anchors[id]),
  )
  const other = routedIds.find((id) => id !== neighbor && data.anchors[id] === data.anchors[neighbor])
  assert.ok(neighbor && other)
  assert.deepEqual(streetLeg(neighbor, other), { minutes: 0, meters: 0, points: [] })
})

test('landmark search distinguishes the venue from nearby bike rental stations', () => {
  for (const [name, id] of [
    ['Buckingham Fountain', 'way/561821879'],
    ['Shedd Aquarium', 'relation/17430414'],
    ['Lincoln Park Zoo', 'relation/5328430'],
    ['Navy Pier', 'way/24800238'],
    ['Field Museum', 'way/24825537'],
    ['Soldier Field', 'relation/16699535'],
  ]) {
    assert.equal(results(name)[0].id, id)
    assert.ok(Object.hasOwn(data.anchors, id))
  }
  assert.ok(getItem('node/5104210322').name.includes('bike station'))
  assert.equal(results('1307 West Webster Avenue')[0].id, 'way/210315045')
})
