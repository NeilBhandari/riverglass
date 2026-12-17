import official from '../src/data/areas.json' with { type: 'json' }
import type { Point } from '../src/geo.ts'
export const neighborhoods: Record<string, Point> = {
  'Old Town': [-87.6366, 41.9083],
  Greektown: [-87.6476, 41.8784],
  'University Village': [-87.6504, 41.8707],
  'Ukrainian Village': [-87.6819, 41.8958],
  'Museum Campus': [-87.6144, 41.8647],
  'Motor Row': [-87.624, 41.8533],
  Bronzeville: [-87.619, 41.816],
  'Garfield Park': [-87.718, 41.884],
  Midway: [-87.738, 41.7866],
  Pilsen: [-87.6619, 41.857],
  Chinatown: [-87.6331, 41.8517],
  'Wicker Park': [-87.6775, 41.9115],
  'River North': [-87.635, 41.892],
  'West Loop': [-87.6536, 41.883],
  Andersonville: [-87.668, 41.98],
  Wrigleyville: [-87.6564, 41.9475],
  'Little Village': [-87.713, 41.844],
  'Fulton Market': [-87.6489, 41.8868],
  'Gold Coast': [-87.6287, 41.9049],
  'South Loop': [-87.6269, 41.8706],
  Streeterville: [-87.6172, 41.8937],
}

// Named destinations outside Chicago stay separate from its 77 community areas.
export const villages: Record<string, Point> = { Norridge: [-87.827284, 41.9633641] }
export const centers: Record<string, Point> = {
  ...Object.fromEntries(Object.entries(official).map(([name, [x, y]]) => [name, [x, y] as Point])),
  ...neighborhoods,
  ...villages,
}
export const areaNames = Object.keys(centers).sort()
export const downtown: Point = [-87.62595, 41.88895]
