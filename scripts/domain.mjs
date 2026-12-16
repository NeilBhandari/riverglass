import { build } from 'vite'
import { readdirSync, readFileSync, renameSync } from 'node:fs'

// Generate one static asset for merging with the portfolio's build output.
// This command never deploys or writes to the portfolio itself.
await build({ mode: 'domain', build: { outDir: 'dist-domain' } })
const files = readdirSync('dist-domain')
if (files.length !== 1 || files[0] !== 'index.html') throw Error('Unexpected extra domain assets.')
const html = readFileSync('dist-domain/index.html')
if (html.length > 25 * 1024 * 1024)
  throw Error('Split the map data before publishing. Static assets must fit in 25 MiB.')
if (
  /(?:gsk_|gh[pousr]_|github_pat_)[a-zA-Z0-9_-]{20,}|GROQ_API_KEY|CF_AI_TOKEN|LITEAPI_SANDBOX_KEY/.test(
    html.toString(),
  )
)
  throw Error('Unexpected private settings in the site build.')
renameSync('dist-domain/index.html', 'dist-domain/riverglass.html')
console.log('Prepared dist-domain/riverglass.html for https://neilbhandari.net/riverglass')
