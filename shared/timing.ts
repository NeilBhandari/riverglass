export type Timing = { start: number; end: number; buffer: number; flex: number }
export const timingFor = (pace?: string): Timing =>
  pace === 'Relaxed'
    ? { start: 600, end: 1080, buffer: 30, flex: 30 }
    : pace === 'Packed'
      ? { start: 510, end: 1260, buffer: 5, flex: 15 }
      : { start: 540, end: 1140, buffer: 15, flex: 30 }

export function validTiming(t: unknown): t is Timing {
  if (!t || typeof t !== 'object' || Array.isArray(t) || Object.keys(t).length !== 4) return false
  const { start, end, buffer, flex } = t as Timing
  return (
    [start, end, buffer, flex].every(Number.isInteger) &&
    start >= 0 &&
    end < 1440 &&
    end - start >= 60 &&
    buffer >= 0 &&
    buffer <= 120 &&
    [0, 15, 30, 60].includes(flex)
  )
}
export const cutoff = (t: Timing) => Math.min(t.end + t.flex, 1440)
