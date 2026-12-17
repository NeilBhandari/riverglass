import { fileURLToPath } from 'node:url'
import { overviewAssets, overviewPlugin } from './scripts/overview-assets.mjs'
import { walkAssets, walkPlugin } from './scripts/walk-assets.mjs'
import { cityAssets, offlineCity, centralHours } from './scripts/city-assets.mjs'
import { env } from 'node:process'
import { readFileSync, readdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { webOrigin } from './shared/origin.ts'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
export default defineConfig(({ mode }) => {
  const host =
    mode === 'production' || mode === 'domain' ? (env.RIVERGLASS_API_ORIGIN?.trim() ?? '') : ''
  if (host && !webOrigin(host))
    throw new Error('RIVERGLASS_API_ORIGIN must be a public HTTPS origin with no path or credentials.')
  const offline = mode === 'production' || mode === 'city'
  const walks = walkAssets(offline, true)
  const overview = overviewAssets(offline)
  const folder = 'public/riverglass-tiles/'
  const tiles = offline
    ? Object.fromEntries(
        readdirSync(folder).map((name) => [
          name,
          gzipSync(readFileSync(folder + name)).toString('base64'),
        ]),
      )
    : null
  return {
    // Node fixtures retain the independent, full-data reference router.
    resolve: {
      alias: [
        {
          find: /^\.\/pedestrian\.ts$/,
          replacement: fileURLToPath(new URL('./src/walkClient.ts', import.meta.url)),
        },
      ],
    },
    publicDir: offline ? false : 'public',
    define: {
      __CENTRAL_HOURS__: JSON.stringify(mode === 'production' ? centralHours(walks.index) : null),
      __CITY_PACK__: JSON.stringify(mode === 'production' ? null : cityAssets(walks.index)),
      __LANDMARK_PHOTOS__: JSON.stringify(overview.pictures),
      __OVERVIEW_INDEX__: JSON.stringify(overview.index),
      __OVERVIEW_OFFLINE__: JSON.stringify(overview.embedded),
      __WALK_INDEX__: JSON.stringify(walks.index),
      __WALK_EMBEDDED__: JSON.stringify(walks.embedded),
      __RIVERGLASS_OFFLINE__: JSON.stringify(tiles),
      'import.meta.env.RIVERGLASS_API_ORIGIN': JSON.stringify(webOrigin(host)),
    },
    base: './',
    plugins: [
      overviewPlugin(overview, offline),
      walkPlugin(walks, offline),
      viteSingleFile(),
      {
        // The single-file plugin places the entire module before the body.
        // Stream the opening UI first in both the hosted and offline editions.
        name: 'riverglass-first-paint',
        enforce: 'post',
        generateBundle: {
          order: 'post',
          handler(_, bundle) {
            const file = bundle['index.html']
            if (!file || file.type !== 'asset') throw Error('Missing Riverglass entry page')
            const html = String(file.source)
            const a = html.indexOf('<script'),
              b = html.indexOf('</script>', a),
              end = html.lastIndexOf('</body>')
            if (a < 0 || b < a || end < b || html.indexOf('id="opening"') < b)
              throw Error('Unexpected script position')
            file.source =
              html.slice(0, a) +
              html.slice(b + 9, end) +
              (mode === 'city' ? offlineCity() : '') +
              html.slice(a, b + 9) +
              html.slice(end)
          },
        },
      },
    ],
    server: {
      fs: {
        deny: [
          '.env',
          '.env.*',
          '**/.env*',
          '*.{crt,pem,key,p12,pfx,cer,der}',
          '.npmrc',
          '.yarnrc.yml',
          '**/.git/**',
          '**/.dev.vars*',
          '**/.wrangler/**',
          '**/worker/**',
        ],
      },
    },
    build: { target: 'es2022', reportCompressedSize: true },
  }
})
