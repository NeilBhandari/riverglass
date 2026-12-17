import { useState } from 'react'
import type { Trip } from '../shared/profile.ts'
import { travelDefaults, describeDefaults, savedDefaults, remember } from './travelDefaults.ts'
export function TravelDefaults({ profile, apply }: { profile?: Trip; apply?: (p: Trip) => void }) {
  const [saved, set] = useState(savedDefaults)
  const [message, say] = useState('')
  const current = profile ? travelDefaults(profile) : saved
  if (!current) return null
  function save(value?: Trip) {
    if (!remember(value)) {
      say('Browser storage is unavailable.')
      return
    }
    set(value)
    say(value ? 'Preferences saved on this device.' : 'Saved preferences removed.')
  }
  return (
    <details className="saved-style">
      <summary>{apply ? 'Use saved preferences' : 'Remember my preferences'}</summary>
      <p>{describeDefaults(current)}</p>
      <p>Optional on this device. Dates, addresses, group details and personal notes stay out.</p>
      {apply ? (
        <button className="small-action" onClick={() => apply(current)}>
          Start with these preferences
        </button>
      ) : (
        <button className="small-action" onClick={() => save(current)}>
          {saved ? 'Update saved preferences' : 'Save preferences'}
        </button>
      )}
      {saved && (
        <button className="small-action" onClick={() => save()}>
          Forget preferences
        </button>
      )}
      {message && <p role="status">{message}</p>}
    </details>
  )
}
