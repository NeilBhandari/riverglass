import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
const html = readFileSync('dist/index.html')
const server = createServer((req, res) => {
  if (req.url === '/riverglass/') {
    res.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8' })
    res.end(html)
  } else {
    res.writeHead(404)
    res.end()
  }
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl'] })
try {
  const p = await browser.newPage()
  const requests = []
  p.on('request', (r) => requests.push(r.url()))
  const url = 'http://127.0.0.1:' + server.address().port + '/riverglass/'
  await p.goto(url)
  await p.waitForFunction(() => window.metrics?.frames > 6)
  assert.deepEqual(requests, [url])
  await p.getByRole('button', { name: 'Explore map' }).click()
  await p.waitForFunction(() => document.querySelectorAll('.marker:not([hidden])').length === 4)
  assert.equal(await p.locator('.marker:visible').count(), 4)
  assert.deepEqual(requests, [url])
  console.log('Passed under the /riverglass/ project path with no additional network requests')
} finally {
  await browser.close()
  server.close()
}
