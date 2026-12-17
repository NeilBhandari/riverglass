import { walkEngine, type Pair, type WalkIndex } from './walkEngine.ts'

import type { Point } from './geo.ts'
let pins: [string, Point][] | undefined
type Request =
  | { pin: [string, Point] }
  | { index: WalkIndex }
  | { id: number; pair: Pair }
  | { cancel: number }
  | { read: number; bytes?: ArrayBuffer | string }
const pending = new Map<number, (value?: ArrayBuffer | string) => void>()
const queue = new Map<number, Pair>()
let active: { id: number; controller: AbortController } | undefined
let next = 0
let engine: ReturnType<typeof walkEngine>
async function read(file: string, signal: AbortSignal) {
  const id = ++next
  const data = await new Promise<ArrayBuffer | string | undefined>((resolve) => {
    const cancel = () => {
      pending.delete(id)
      resolve(undefined)
    }
    signal.addEventListener('abort', cancel, { once: true })
    pending.set(id, (value) => {
      signal.removeEventListener('abort', cancel)
      pending.delete(id)
      resolve(value)
    })
    self.postMessage({ read: id, file, id: active!.id })
  })
  signal.throwIfAborted()
  if (!data) throw Error('Walk file unavailable')
  return typeof data === 'string'
    ? Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    : new Uint8Array(data)
}
async function pump() {
  if (active) return
  // Serialize searches so adjacent legs share one bounded section cache.
  for (const [id, pair] of queue) {
    queue.delete(id)
    const controller = new AbortController()
    active = { id, controller }
    try {
      const walk = await engine.route(pair, controller.signal)
      if (!controller.signal.aborted) self.postMessage({ id, walk, stats: engine.stats() })
    } catch {
      if (!controller.signal.aborted) self.postMessage({ id, failed: true, stats: engine.stats() })
    } finally {
      controller.abort()
      active = undefined
    }
  }
}
self.onmessage = ({ data }: { data: Request }) => {
  if ('index' in data) {
    pins = data.index.regional?.pins
    engine = walkEngine(data.index, read)
  } else if ('pin' in data) pins?.push(data.pin)
  else if ('read' in data) pending.get(data.read)?.(data.bytes)
  else if ('cancel' in data) {
    queue.delete(data.cancel)
    if (active?.id === data.cancel) active.controller.abort()
  } else {
    queue.set(data.id, data.pair)
    void pump()
  }
}
