import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Keep the local simulator's configuration separate from any Cloudflare account.
const hasEnv = existsSync('worker/.env')
const executable = fileURLToPath(new URL('bin/wrangler.js', import.meta.resolve('wrangler/package.json')))
const result = spawnSync(
  process.execPath,
  [
    executable,
    'dev',
    '--local',
    '--ip',
    '127.0.0.1',
    '--port',
    '8787',
    '--config',
    'worker/wrangler.jsonc',
    ...(hasEnv ? ['--env-file', resolve('worker/.env')] : []),
  ],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      XDG_CONFIG_HOME: resolve('.wrangler/config'),
      WRANGLER_LOG_PATH: resolve('.wrangler/logs'),
      WRANGLER_LOG_SANITIZE: 'true',
      WRANGLER_SEND_METRICS: 'false',
      CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: hasEnv ? 'true' : 'false',
      CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
    },
  },
)
if (result.error) throw result.error
process.exitCode = result.status ?? 1
