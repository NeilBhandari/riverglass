export function reply(status: number, data: object) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
  })
}
export async function readJson(request: Request | Response, maxBytes = 512) {
  const reader = request.body?.getReader()
  if (!reader) return null
  const buf = new Uint8Array(maxBytes)
  let used = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    if (used + value.length > buf.length) {
      await reader.cancel()
      return null
    }
    buf.set(value, used)
    used += value.length
  }
  return JSON.parse(new TextDecoder().decode(buf.subarray(0, used)))
}
