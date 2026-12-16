import { cityFiles } from './city-assets.mjs'
const city = new Set(cityFiles().map((f) => '/riverglass-city/' + f))
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import manifest from '../src/data/neighborhoods.json' with { type: 'json' }

const allowed = new Set(Object.values(manifest.tiles).map((t) => t.file))
export async function serveTile(route, origin) {
  const request = route.request()
  const url = new URL(request.url())
  if (
    url.origin === origin &&
    /^\/riverglass-overview\/photo-[0-3]-[0-9a-f]{16}\.jpg$/.test(url.pathname)
  ) {
    assert.equal(request.method(), 'GET')
    await route.fulfill({ contentType: 'image/jpeg', body: readFileSync('dist-local' + url.pathname) })
    return true
  }
  if (
    url.origin === origin &&
    /^\/riverglass-(walk\/(streets|origins|roads|rail)-[0-9_-]+|overview\/-?\d+_-?\d+)-[0-9a-f]{16}[.]bin$/.test(
      url.pathname,
    )
  ) {
    assert.equal(request.method(), 'GET')
    assert.equal(url.search, '')
    await route.fulfill({
      contentType: 'application/octet-stream',
      body: readFileSync('dist-local' + url.pathname),
    })
    return true
  }
  if (url.origin === origin && city.has(url.pathname)) {
    assert.equal(request.method(), 'GET')
    await route.fulfill({
      contentType: 'application/octet-stream',
      body: readFileSync('dist-local' + url.pathname),
    })
    return true
  }
  const name = url.pathname.slice('/riverglass-tiles/'.length)
  if (url.origin !== origin || url.pathname !== '/riverglass-tiles/' + name || !allowed.has(name))
    return false
  assert.equal(request.method(), 'GET')
  assert.equal(url.search, '')
  await route.fulfill({
    contentType: 'application/json',
    body: readFileSync('dist-local/riverglass-tiles/' + name),
  })
  return true
}
