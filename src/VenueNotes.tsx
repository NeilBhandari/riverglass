import { retiredSites } from './visitor.ts'
import { venueInfo, dietLabels } from './venueInfo.ts'
import type { Item } from './discovery.ts'

export function VenueNotes({ item }: { item: Item }) {
  const old = retiredSites.get(item.id)
  if (old)
    return (
      <div className="venue-notes">
        <strong>{old.reason}</strong>
        <a href={old.source} target="_blank" rel="noopener noreferrer">
          Current location ↗
        </a>
      </div>
    )
  const info = venueInfo(item.id)
  if (!info) return null
  const access = info.tags.some((t) => t.toLowerCase().includes('wheelchair'))
  const food = info.tags.some((t) => dietLabels.includes(t))
  return (
    <div className="venue-notes">
      {!!info.tags.length && (
        <div className="venue-tags">
          {info.tags.map((tag) => (
            <span key={tag}>{tag}</span>
          ))}
        </div>
      )}
      {info.tip && <div>{info.tip}</div>}
      {access && <div>Access refers to the venue. Confirm the entrance and route separately.</div>}
      {food && <div>Ask about ingredients and cross-contact before ordering.</div>}
      <div className="venue-source">
        {info.accessSource && (
          <a href={info.accessSource} target="_blank" rel="noopener noreferrer">
            Venue access ↗
          </a>
        )}
        {info.menu && (
          <a href={info.menu} target="_blank" rel="noopener noreferrer">
            Venue menu ↗
          </a>
        )}
        {info.url && (
          <a href={info.url} target="_blank" rel="noopener noreferrer">
            {info.source} ↗
          </a>
        )}
        {!!info.tags.length &&
          !info.menu &&
          !info.accessSource &&
          (!info.source || (info.source === 'Chicago Park District' && item.kind !== 'fieldhouse')) && (
            <span>Features from OpenStreetMap</span>
          )}
      </div>
    </div>
  )
}
