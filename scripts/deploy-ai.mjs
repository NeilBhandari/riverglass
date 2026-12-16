import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { webOrigin } from '../shared/origin.ts'

const required = ['AI_FREE_ONLY', 'GROQ_API_KEY', 'CF_AI_ACCOUNT_ID', 'CF_AI_TOKEN']
export function verifySettings(raw) {
  // Allow exactly the planner settings. Never upload unrelated local secrets.
  const entries = raw
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter((x) => x && !x.startsWith('#'))
  if (
    entries.length !== required.length ||
    entries.some(
      (x) =>
        !required.includes(x.split('=')[0].trim()) ||
        !/^[A-Z_]+\s*=\s*(?:[A-Za-z0-9_.-]+|"[A-Za-z0-9_.-]+"|'[A-Za-z0-9_.-]+')$/.test(x),
    )
  )
    return false
  const values = parseEnv(raw.replace(/^\uFEFF/, ''))
  return (
    values.AI_FREE_ONLY === 'true' &&
    /^gsk_[A-Za-z0-9_-]{20,180}$/.test(values.GROQ_API_KEY ?? '') &&
    /^[a-f\d]{32}$/i.test(values.CF_AI_ACCOUNT_ID ?? '') &&
    /^[A-Za-z0-9_.-]{20,300}$/.test(values.CF_AI_TOKEN ?? '') &&
    !values.CF_AI_TOKEN.startsWith('YOUR_')
  )
}
function run() {
  const dry = process.argv[2] === '--dry-run'
  const site = dry ? 'https://demo.example.org' : webOrigin(process.argv[2])
  if (!site || process.argv.length !== 3)
    throw new Error('Provide the exact HTTPS website origin, without the project path.')
  const file = resolve('worker/.env')
  const args = ['deploy', '--config', 'worker/wrangler.public.jsonc', '--var', 'SITE_ORIGIN:' + site]
  const env = {
    ...process.env,
    WRANGLER_SEND_METRICS: 'false',
    WRANGLER_LOG_SANITIZE: 'true',
    WRANGLER_LOG_PATH: resolve('.wrangler/logs'),
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
    CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
  }
  // Shell values must never silently replace the four validated private values.
  for (const name of required) delete env[name]
  if (dry) {
    args.push('--dry-run', '--outdir', resolve('.wrangler/public-check'))
    env.XDG_CONFIG_HOME = resolve('.wrangler/config')
  } else {
    let raw
    try {
      raw = readFileSync(file, 'utf8')
    } catch {
      throw new Error('Set up worker/.env privately before deploying.')
    }
    if (!verifySettings(raw))
      throw new Error(
        'Check the four planner settings, remove extra keys and verify free-only access before deploying.',
      )
    env.CLOUDFLARE_ACCOUNT_ID = parseEnv(raw.replace(/^\uFEFF/, '')).CF_AI_ACCOUNT_ID
    args.push('--strict', '--secrets-file', file)
  }
  const cli = fileURLToPath(new URL('bin/wrangler.js', import.meta.resolve('wrangler/package.json')))
  const result = spawnSync(process.execPath, [cli, ...args], { env, stdio: 'inherit' })
  process.exitCode = result.status ?? 1
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run()
