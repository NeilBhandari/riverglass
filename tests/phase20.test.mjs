import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture, mall, airport, park, town } from './ctaFixture.mjs'
import { along, advance, nearestTransfer, routeTrack, sectionAt } from '../src/routeTrack.ts'
import { routeAdvice } from '../src/routeAdvice.ts'

test('both directions keep the exact street, bus, transfer and rail geometry for every seek', async () => {
  const { run, files } = fixture()
  const trips = [
    await run(mall, airport),
    await run(airport, mall),
    await run(mall, airport, 'fastest', undefined, true),
    await run(park, town),
  ]
  const count = files.length
  for (const leg of trips) {
    const [track] = routeTrack({
      stops: [{ stop: { custom: 'Start' } }, { stop: { custom: 'End' }, leg }],
    })
    const { sections, points } = track
    assert.deepEqual(
      sections.flatMap((s) => (s.ride ? [s.kind] : [])),
      leg.rides.map((r) => r.vehicle),
    )
    const covered = sections
      .flatMap((s) =>
        Array.from(
          { length: s.end - s.start },
          (_, j) => track.offsets[s.start + j + 1] - track.offsets[s.start + j],
        ),
      )
      .reduce((a, b) => a + b)
    assert.ok(Math.abs(covered - track.length) < 1e-6)
    for (const s of sections) {
      assert.strictEqual(sectionAt(track, s.fraction), s)
      const [x, y] = points[s.start]
      const pos = along(track, s.fraction)
      assert.ok(Math.hypot(pos[0] - x, pos[1] - y) < 0.001)
      if (s.ride) {
        const marker = nearestTransfer([track], ([a, b]) => [a, b, 1], x, y, 0.5)
        assert.equal(marker.fraction, s.fraction)
        assert.equal(
          nearestTransfer([track], ([a, b]) => [a, b, -1], x, y, 0.5),
          undefined,
        )
      }
    }
    if (leg === trips[0]) {
      assert.deepEqual(
        sections.filter((s) => s.ride).map((s) => s.label),
        ['#90', 'Blue Line'],
      )
      assert.ok(
        sections.some((s, i) => s.kind === 'walk' && sections[i - 1]?.ride && sections[i + 1]?.ride),
      )
    }
  }
  assert.equal(files.length, count)
})
test('connected playback preserves mode, seeks past duplicate points and halts at a missing connection', () => {
  const points = [
    [0, 0],
    [0, 0],
    [20, 10],
  ]
  const stops = ['A', 'B', 'C', 'D', 'E'].map((custom, i) => ({
    stop: { custom },
    leg: i !== 3 ? { points, meters: 50, minutes: 1, mode: i === 2 ? 'drive' : 'bike' } : undefined,
  }))
  const track = routeTrack({ stops })
  assert.deepEqual(
    track.map((t) => t.sections[0].kind),
    ['bike', 'drive', 'bike'],
  )
  assert.deepEqual(advance(track, { index: 0, fraction: 0.5 }, 50), {
    index: 1,
    fraction: 0.5,
    playing: true,
  })
  assert.deepEqual(advance(track, { index: 0, fraction: 0 }, 110), {
    index: 1,
    fraction: 1,
    playing: false,
  })
})
test('on-device route advice uses cached priorities, quotes actual tradeoffs and handles partial days', async () => {
  const { run, files } = fixture()
  const leg = await run(park, town)
  const count = files.length
  const day = {
    minutes: leg.minutes,
    walkingMinutes: leg.walkMinutes,
    connections: [undefined, { key: 'dest', mode: 'fastest', leg }],
    missing: 1,
  }
  const advice = routeAdvice(day)
  assert.equal(advice.option.slot, 1)
  assert.equal(advice.option.mode, 'least')
  assert.match(advice.option.facts, /less walking/)
  assert.match(advice.totals, /mapped legs/)
  const slower = await run(park, town, 'cheapest')
  const late = routeAdvice({ ...day, late: true, connections: [{ mode: 'cheapest', leg: slower }] })
  assert.equal(late.option.mode, 'fastest')
  assert.ok(slower.minutes > leg.minutes)
  assert.ok(late.option.facts.includes(slower.minutes - leg.minutes + ' min faster'))
  assert.match(late.option.facts, /\$0\.25 more per adult/)
  assert.equal(files.length, count)
  assert.equal(routeAdvice({ ...day, minutes: 0 }), undefined)
  assert.equal(routeAdvice({ ...day, connections: [] }).option, undefined)
})
