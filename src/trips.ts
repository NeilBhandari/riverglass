import { validTrip, type Trip } from '../shared/profile.ts'
import { cityBuilding, keepBuilding, extraPlaces } from './cityData.ts'
import { getItem } from './discovery.ts'
import { validPlan, type Plan } from './itinerary.ts'
import { extraId } from './venueInfo.ts'
import type { Point } from './geo.ts'

export const legacyKey = 'riverglass.chicago.brief.v1'
export const currentKey = 'riverglass.chicago.current.v1'
export const tripPrefix = 'riverglass.chicago.trip.v1.'
export const fileLimit = 5 * 1024 * 1024

// Only a picked building outside the permanent directory needs a label and pin.
// No meshes, paths, AI messages, request state or undo history belong in a save.
type Pin = {
  id: string
  name: string
  address: string
  center: Point
  height: number
  kind: string
}
export type Journey = {
  id: string
  updated: number
  title: string
  profile: Trip
  plan?: Plan
  day: number
  pins?: Pin[]
}

export function blank(): Journey {
  const id = Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) =>
    n.toString(16).padStart(8, '0'),
  ).join('')
  return { id, updated: 0, title: 'My Chicago trip', profile: {}, day: 1 }
}
export function renamed(item: Journey, title: string): Journey {
  if (!validName(title))
    throw Error('Choose a name between 1 and 120 characters without angle brackets.')
  return { ...item, title, plan: item.plan && { ...item.plan, title } }
}
function validName(s: unknown): s is string {
  return (
    typeof s === 'string' &&
    !!s.trim() &&
    s.length <= 120 &&
    !/[<>]/.test(s) &&
    !Array.from(s).some((c) => c.charCodeAt(0) < 32)
  )
}
function keys(obj: object, allowed: string) {
  const names = allowed.split(' ')
  return Object.keys(obj).every((key) => names.includes(key))
}
function validPin(p: Pin) {
  return (
    p &&
    keys(p, 'id name address kind height center') &&
    typeof p.id === 'string' &&
    (/^(way|relation)\/\d{1,19}$/.test(p.id) || extraId.test(p.id)) &&
    [p.name, p.address, p.kind].every(
      (s) => typeof s === 'string' && s.length < 512 && !/[<>]/.test(s),
    ) &&
    !!p.kind &&
    Number.isFinite(p.height) &&
    p.height >= 0 &&
    p.height < 1000 &&
    Array.isArray(p.center) &&
    p.center.length === 2 &&
    p.center.every(Number.isFinite) &&
    p.center[0] > -88.1 &&
    p.center[0] < -87.4 &&
    p.center[1] > 41.5 &&
    p.center[1] < 42.1
  )
}
function placeIds(plan: Plan) {
  const ids = new Set<string>()
  for (const stay of plan.stays) if (stay.id) ids.add(stay.id)
  for (const day of Object.values(plan.days)) for (const a of day.stops) if (a.id) ids.add(a.id)
  return ids
}
function withPins(item: Journey) {
  if (!item.plan) return item
  const pins: Pin[] = []
  for (const id of placeIds(item.plan)) {
    const place = extraPlaces.get(id)
    if (place) {
      pins.push({
        id,
        name: place.name,
        center: place.point,
        kind: place.type,
        address: '',
        height: 0,
      })
      continue
    }
    const b = cityBuilding(id) ?? item.pins?.find((pin) => pin.id === id)
    if (b)
      pins.push({
        id,
        name: b.name,
        address: b.address,
        center: b.center,
        height: b.height ?? 0,
        kind: b.kind,
      })
  }
  return { ...item, pins: pins.length ? pins : undefined }
}
export function restorePins(item: Journey) {
  for (const p of item.pins ?? []) {
    if (p.id.startsWith('poi/') && !getItem(p.id)) {
      extraPlaces.set(p.id, { id: p.id, name: p.name, point: p.center, type: p.kind, site: '' })
      continue
    }
    if (!getItem(p.id))
      keepBuilding({ ...p, anchor: p.center, base: 0, levels: null, parts: [], rings: [] })
  }
}
export function checkJourney(j: Journey) {
  if (
    !j ||
    !keys(j, 'id updated title profile day plan pins') ||
    typeof j.id !== 'string' ||
    !/^(original|[0-9a-f]{32})$/.test(j.id) ||
    !Number.isSafeInteger(j.updated) ||
    j.updated < 0 ||
    !validName(j.title) ||
    !validTrip(j.profile) ||
    !Object.keys(j.profile).length ||
    !Number.isSafeInteger(j.day) ||
    j.day < 1 ||
    (j.pins !== undefined && (!Array.isArray(j.pins) || !j.pins.every(validPin)))
  )
    return false
  const p = j.plan
  if (p === undefined) return j.day === 1 && !j.pins
  const pins = new Map((j.pins ?? []).map((pin) => [pin.id, pin.kind]))
  if (
    !validPlan(p, pins) ||
    p.title !== j.title ||
    j.day > p.profile.days! ||
    !keys(p, 'title profile stays staysEdited days flights allowances memory') ||
    !p.stays.every((s) => keys(s, 'id custom from until rate'))
  )
    return false
  const ids = placeIds(p)
  if (j.pins?.some((pin) => !ids.has(pin.id)) || pins.size !== (j.pins?.length ?? 0)) return false
  return Object.values(p.days).every(
    (day) =>
      keys(day, 'stops edited modes timing detours') &&
      day.stops.every((s) => keys(s, 'id custom duration time price perPerson locked waitAfter')) &&
      Object.keys(day.modes ?? {}).every((k) => /^[a-zA-Z0-9_/-]+\|[a-zA-Z0-9_/-]+\|\d+$/.test(k)),
  )
}
export function decode(text: string) {
  return JSON.parse(text, (key, value) => {
    if (['__proto__', 'prototype', 'constructor'].includes(key)) throw Error('Invalid file')
    return value
  })
}
export function readTrip(storage: Storage, id: string): Journey {
  const item = decode(storage.getItem(tripPrefix + id) ?? 'null')
  if (!checkJourney(item) || item.id !== id) throw Error('This trip could not be read in this edition.')
  return item as Journey
}
export function current(storage: Storage): Journey | undefined {
  const id = storage.getItem(currentKey)
  if (id !== null) return id ? readTrip(storage, id) : undefined
  const raw = decode(storage.getItem(legacyKey) ?? 'null')
  if (!raw) return
  const base = { ...blank(), id: 'original' }
  if (raw.version === 2 && validPlan(raw.plan)) {
    const { plan, day } = raw
    return {
      ...base,
      title: plan.title,
      plan,
      profile: plan.profile,
      day: Number.isSafeInteger(day) && day >= 1 && day <= plan.profile.days! ? day : 1,
    }
  }
  if (validTrip(raw) && Object.keys(raw).length) return { ...base, profile: raw }
  throw Error('Unreadable saved trip')
}
export function listTrips(storage: Storage) {
  const items: Journey[] = []
  let unavailable = 0
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)
    if (!key?.startsWith(tripPrefix)) continue
    try {
      items.push(readTrip(storage, key.slice(tripPrefix.length)))
    } catch {
      unavailable++
    }
  }
  return { items: items.sort((a, b) => b.updated - a.updated), unavailable }
}
function unchanged(storage: Storage, item: Journey) {
  const saved = storage.getItem(tripPrefix + item.id)
  if ((saved ? decode(saved).updated : 0) !== item.updated)
    throw Error('This trip changed in another tab. Reopen it or duplicate your edits first.')
}
export function persist(storage: Storage, input: Journey, activate = true) {
  unchanged(storage, input)
  const item = withPins({ ...input, updated: Math.max(Date.now(), input.updated + 1) })
  if (!checkJourney(item)) throw Error('Some trip details could not be saved.')
  const key = tripPrefix + item.id
  const old = storage.getItem(key)
  storage.setItem(key, JSON.stringify(item))
  try {
    if (activate && storage.getItem(currentKey) !== item.id) storage.setItem(currentKey, item.id)
  } catch (error) {
    if (old === null) storage.removeItem(key)
    else storage.setItem(key, old)
    throw error
  }
  if (item.id === 'original') storage.removeItem(legacyKey)
  return item
}
export function removeTrip(storage: Storage, item: Journey) {
  unchanged(storage, item)
  if (storage.getItem(currentKey) === item.id) storage.setItem(currentKey, '')
  storage.removeItem(tripPrefix + item.id)
  if (item.id === 'original') storage.removeItem(legacyKey)
}
export function availableName(base: string, entries: Journey[]) {
  const names = new Set(entries.map((entry) => entry.title.toLowerCase()))
  let title = base
  for (let number = 2; names.has(title.toLowerCase()); number++) {
    const suffix = ' (' + number + ')'
    title = base.slice(0, 120 - suffix.length) + suffix
  }
  return title
}
export function duplicate(item: Journey, title: string) {
  return renamed({ ...item, id: blank().id, updated: 0 }, title)
}
export function backup(item: Journey) {
  const { title, profile, plan, day, pins } = withPins(item)
  return JSON.stringify({
    format: 'riverglass.chicago',
    version: 1,
    trip: { title, profile, plan, day, pins },
  })
}
export function importTrip(text: string): Journey {
  if (text.length > fileLimit) throw Error('Choose a trip file smaller than 5 MB.')
  try {
    const raw = decode(text)
    if (
      raw.format === 'riverglass.chicago' &&
      raw.version === 1 &&
      keys(raw, 'format version trip') &&
      keys(raw.trip, 'title profile plan day pins')
    ) {
      const item = { ...blank(), ...raw.trip }
      if (checkJourney(item)) return item
    }
  } catch {
    /* Give one useful message for malformed and unrecognized files. */
  }
  throw Error('Choose a valid Riverglass trip file for this edition of Chicago.')
}
