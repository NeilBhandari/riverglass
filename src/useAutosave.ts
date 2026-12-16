import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { type Journey, persist } from './trips.ts'
import type { Trip } from '../shared/profile.ts'
import type { Plan } from './itinerary.ts'

export function saveError(error: unknown) {
  if (error instanceof Error && error.message.includes('another tab')) return error.message
  return 'Couldn’t save on this device. Keep this tab open and export a backup from My trips.'
}
// Only committed planner data creates writes. Hover, playback, route jumps,
// typed messages and unconfirmed AI suggestions never touch storage.
export function useAutosave(initial: Journey, profile: Trip, plan: Plan | undefined, day: number) {
  const item = useMemo<Journey>(
    () => ({
      id: initial.id,
      updated: initial.updated,
      title: plan?.title ?? initial.title,
      profile,
      plan,
      day,
    }),
    [initial, profile, plan, day],
  )
  const revision = useRef(initial.updated)
  const [stored, setStored] = useState<Journey | undefined>(initial.updated ? item : undefined)
  const [error, setError] = useState('')
  const timer = useRef<number | undefined>(undefined)
  const current = useCallback(() => ({ ...item, updated: revision.current }), [item])
  const dirty = stored !== item && (Object.keys(profile).length > 0 || !!plan)
  const flush = useCallback(() => {
    window.clearTimeout(timer.current)
    if (!dirty) return true
    try {
      const result = persist(localStorage, current())
      revision.current = result.updated
      setStored(item)
      setError('')
      return true
    } catch (e) {
      setError(saveError(e))
      return false
    }
  }, [current, item, dirty])
  useLayoutEffect(() => {
    if (!dirty) return
    const hide = () => {
      if (document.hidden) flush()
    }
    const now = () => {
      flush()
    }
    timer.current = window.setTimeout(now, initial.id === 'original' && !revision.current ? 0 : 450)
    window.addEventListener('pagehide', now)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.clearTimeout(timer.current)
      window.removeEventListener('pagehide', now)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [dirty, flush, initial.id])
  return { current, flush, error, saved: !!stored && !dirty, dirty }
}
