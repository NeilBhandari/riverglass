import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { stdin, stdout } from 'node:process'
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const config = new URL('../worker/.env', import.meta.url)
const temp = new URL('../worker/.env.setup', import.meta.url)
export function updateSettings(contents, groq, id, token) {
  const next = { AI_FREE_ONLY: 'true' }
  if (groq) {
    if (!/^gsk_[A-Za-z0-9_-]{20,180}$/.test(groq)) throw new Error('Groq key format not recognized.')
    next.GROQ_API_KEY = groq
  }
  if (token || id) {
    if (!/^[a-f\d]{32}$/i.test(id) || !/^[A-Za-z0-9_.-]{20,300}$/.test(token))
      throw new Error('Check the Cloudflare account ID and Workers AI token.')
    next.CF_AI_ACCOUNT_ID = id
    next.CF_AI_TOKEN = token
  }
  if (!groq && !token) throw new Error('No credentials entered.')
  const kept = contents
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => !Object.hasOwn(next, line.match(/^\s*(?:export\s+)?(\w+)\s*=/)?.[1] ?? ''))
  return [...kept, ...Object.entries(next).map(([key, value]) => key + '=' + value), '']
    .join('\n')
    .trimStart()
}
async function setup() {
  if (!stdin.isTTY || !stdout.isTTY) throw new Error('Open in a private terminal.')
  let mute = false
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!mute) stdout.write(chunk)
      done()
    },
  })
  const rl = createInterface({ input: stdin, output, terminal: true, historySize: 0 })
  rl.on('SIGINT', () => {
    rl.close()
    process.exit(1)
  })
  async function secret(label) {
    stdout.write(label + ' (hidden, press Enter after pasting) > ')
    mute = true
    const answer = await rl.question('')
    mute = false
    stdout.write('\n')
    return answer.trim()
  }
  try {
    console.log('Riverglass | Private AI setup\n')
    console.log('This writes a local, unencrypted worker/.env file, ignored by Git.')
    console.log('Keep the file private. Blank providers keep existing settings.')
    console.log('No requests are sent by setup. Use only free accounts without paid overages.\n')
    const confirm = await rl.question(
      'Have you confirmed free-only access for the providers you will use? (yes/no) ',
    )
    if (confirm.trim().toLowerCase() !== 'yes') {
      console.log('No changes made.')
      return
    }
    const groq = await secret('Groq API key')
    const id = await secret('Cloudflare Account ID')
    const token = id ? await secret('Cloudflare Workers AI token') : ''
    const old = existsSync(config) ? readFileSync(config, 'utf8') : ''
    const data = updateSettings(old, groq, id, token)
    writeFileSync(temp, data, { mode: 0o600, flag: 'wx' })
    renameSync(temp, config)
    console.log('Saved locally. Start or restart the Worker, then choose Plan my trip and Use AI.')
  } finally {
    rl.close()
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  setup()
    .catch((e) => {
      console.error(
        [
          'Groq key format not recognized.',
          'Check the Cloudflare account ID and Workers AI token.',
          'No credentials entered.',
          'Open in a private terminal.',
        ].includes(e.message)
          ? e.message
          : 'Setup could not save. Check the private Worker folder.',
      )
      process.exitCode = 1
    })
    .finally(() => stdout.write('', () => process.exit(process.exitCode ?? 0)))
}
