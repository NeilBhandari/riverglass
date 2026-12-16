import data from './data/chicago.json' with { type: 'json' }
import { projection, associate, type City, type Place } from './geo.ts'
export const city = data as unknown as City
export const { local, world } = projection(city.origin)
export const buildings = new Map(city.buildings.map((b) => [b.id, b]))
export const placesByBuilding = new Map<string, Place[]>()
export const placeLinks = city.places.map((place) => {
  const building = associate(place, city.buildings)
  if (building) placesByBuilding.set(building.id, [...(placesByBuilding.get(building.id) ?? []), place])
  return { place, building }
})
export const stops = ['way/124873919', 'way/147399567', 'relation/17460539', 'way/150407241'].map((id) =>
  buildings.get(id)!,
)
