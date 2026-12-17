import type { Plan } from './itinerary.ts'
import { fact } from './theme.ts'
import { costOf } from './itinerary.ts'
import { getItem } from './discovery.ts'
import { foodTypes } from './guide.ts'
import { weekday } from './hours.ts'
export type Allowances = { meal: number; visit: number; ride: number; night: number }
export function validAllowances(value: unknown): value is Allowances {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 4)
    return false
  return ['meal', 'visit', 'ride', 'night'].every((k) => {
    const v = (value as Record<string, number>)[k]
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1000000
  })
}
export function allowanceDefaults(plan: Plan): Allowances | undefined {
  if (plan.allowances) return plan.allowances
  if ((plan.profile.currency ?? 'USD') !== 'USD') return
  return { meal: 25, visit: 15, ride: plan.profile.transport === 'Walk' ? 0 : 8, night: 150 }
}
export function forecast(plan: Plan, day: number, settings = allowanceDefaults(plan)) {
  const { profile: p } = plan
  const count = p.days!,
    people = p.travelers!
  const costs = costOf(plan)
  let nights = p.lodging === false ? 0 : count - 1
  let dayCost = 0,
    extras = 0,
    unpriced = 0
  const cents = (v: number) => Math.round(v * 100)
  for (const s of plan.stays)
    if (p.lodging !== false && s.rate !== undefined) {
      nights -= s.until - s.from
      if (day >= s.from && day < s.until) dayCost += cents(s.rate)
    }
  const rides = settings ? cents(settings.ride) * people : 0
  if (settings) {
    extras += rides * count + cents(settings.night) * nights
    dayCost += rides
    if (
      day < count &&
      p.lodging !== false &&
      !plan.stays.some((s) => s.rate !== undefined && day >= s.from && day < s.until)
    )
      dayCost += cents(settings.night)
  }
  for (const [key, d] of Object.entries(plan.days)) {
    for (const s of d.stops) {
      if (s.price !== undefined) {
        if (+key === day) dayCost += cents(s.price) * (s.perPerson ? people : 1)
        continue
      }
      const info = s.id ? fact({ id: s.id }) : undefined
      if (
        info?.entry === 'Free entry' ||
        (info?.freeWeekday !== undefined && weekday(p.start, +key) === info.freeWeekday)
      )
        continue
      if (!settings || !s.id) {
        unpriced++
        continue
      }
      const item = getItem(s.id)
      const admission = (p.currency ?? 'USD') === 'USD' ? info?.admissionUSD : undefined
      if (!item && admission === undefined) {
        unpriced++
        continue
      }
      const cost =
        cents(admission ?? (foodTypes.has(item!.kind) ? settings.meal : settings.visit)) * people
      extras += cost
      if (+key === day) dayCost += cost
    }
  }
  if (!settings) unpriced += nights
  if (p.flights && plan.flights === undefined) unpriced++
  const safe = Number.isSafeInteger(extras) && Number.isSafeInteger(cents(costs.total) + extras)
  const total = safe ? (cents(costs.total) + extras) / 100 : undefined
  const remaining =
    typeof p.budget === 'number' && total !== undefined
      ? (cents(p.budget) - cents(total)) / 100
      : undefined
  return {
    total,
    remaining,
    day: dayCost / 100,
    extras: safe ? extras / 100 : undefined,
    unpriced,
    nights,
    daily:
      typeof p.budget === 'number'
        ? Math.floor(
            (cents(p.budget) -
              cents(p.lodging === false ? 0 : costs.lodging) -
              cents(settings?.night ?? 0) * nights -
              cents(p.flights ? (plan.flights ?? 0) : 0)) /
              count,
          ) / 100
        : undefined,
  }
}
