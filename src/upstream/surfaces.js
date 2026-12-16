// Adapted from Yusuf Eminoglu's 3D OSM Model app.js (MIT, see licenses).
// Shape coordinates already provided as [east, south] in local metres.
import * as THREE from 'three'
const metersToLocal = (east, south) => [east,south]
function shapeFromLocalPolygon(poly) {
  const outer = poly?.[0];
  if (!outer || outer.length < 3) return null;
  const shape = new THREE.Shape();
  outer.forEach((c, i) => {
    const [x, z] = metersToLocal(c[0], c[1]);
    if (i === 0) shape.moveTo(x, z); else shape.lineTo(x, z);
  });
  for (let h = 1; h < poly.length; h++) {
    const ring = poly[h];
    if (!ring || ring.length < 3) continue;
    const path = new THREE.Path();
    ring.forEach((c, i) => {
      const [x, z] = metersToLocal(c[0], c[1]);
      if (i === 0) path.moveTo(x, z); else path.lineTo(x, z);
    });
    shape.holes.push(path);
  }
  return shape;
}
// Default carriageway surface width (m) per OSM highway class, used when the way
// has no explicit `width` tag. The global "Road width" control acts as a
// multiplier (8 m = 1.0×), so widening it scales every class up together — main
// roads stay wider than service ways / paths instead of every road being 8 m.
const ROAD_WIDTH_BY_CLASS = {
  motorway: 14, trunk: 12, primary: 10, secondary: 8.5, tertiary: 7,
  living_street: 5.5, residential: 6, unclassified: 6, road: 6,
  pedestrian: 5, service: 4,
  track: 3.5, footway: 2.5, path: 2.2, cycleway: 2.5, bridleway: 2.2, corridor: 2.2, steps: 2.5
};
function treeCrownGeometry(shape, realisticMode = false) {
  switch (shape) {
    case 'linden': return new THREE.SphereGeometry(1, realisticMode ? 16 : 8, realisticMode ? 12 : 6);
    case 'plane': return realisticMode ? new THREE.SphereGeometry(1, 14, 10) : new THREE.DodecahedronGeometry(1, 1);
    case 'compact': return realisticMode ? new THREE.IcosahedronGeometry(1, 2) : new THREE.IcosahedronGeometry(1, 1);
    case 'columnar': return new THREE.CylinderGeometry(0.62, 0.78, 2.1, realisticMode ? 14 : 10);
    case 'olive': return new THREE.SphereGeometry(1, realisticMode ? 14 : 7, realisticMode ? 10 : 5);
    case 'cypress': return new THREE.ConeGeometry(1, 2.8, realisticMode ? 14 : 10);
    case 'palm': return new THREE.ConeGeometry(1, 1.2, realisticMode ? 10 : 6);
    case 'jacaranda': return realisticMode ? new THREE.SphereGeometry(1, 14, 10) : new THREE.DodecahedronGeometry(1, 0);
    case 'pine': return new THREE.ConeGeometry(1, 2.5, realisticMode ? 14 : 9);
    case 'broadleaf': return new THREE.SphereGeometry(1, realisticMode ? 16 : 10, realisticMode ? 12 : 7);
    default: return new THREE.SphereGeometry(1, realisticMode ? 16 : 8, realisticMode ? 12 : 6);
  }
}
export {shapeFromLocalPolygon, ROAD_WIDTH_BY_CLASS, treeCrownGeometry}

