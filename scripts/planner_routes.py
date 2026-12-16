"""Precompute pedestrian routes for the itinerary. Invoked by route.py --planner."""
import base64
import gzip
import json
import math
from pathlib import Path

import valhalla
from valhalla.utils import decode_polyline

# Use mapped places and a small set of additional named Chicago sights.
sights = {
    'Nordstrom', 'Aon Center', 'Two Prudential Plaza', 'Leo Burnett Building',
    '77 West Wacker', '330 North Wabash', 'Aqua', 'Reid-Murdoch Center',
    '35 East Wacker', 'Chicago Theatre', 'Page Brothers Building', 'Joffrey Tower',
    'One Prudential Plaza', 'Old Republic Building', '333 North Michigan',
    'London Guarantee Building', 'Tribune Tower', 'Wrigley Building', 'NBC Tower',
    'Blue Chicago', 'Arts Club of Chicago', 'Tree Studios', 'Former Medinah Temple',
    'Apple Store', 'The Shops at North Bridge', 'Marina City 1', 'Crain Communications Building',
    'Former Chicago Historical Society Building', 'Illinois Holocaust Museum Presents Experience360',
}
icons = ['way/124873919', 'way/147399567', 'relation/17460539', 'way/150407241']


def encode(row):
    raw = json.dumps(row, separators=(',', ':')).encode()
    return base64.b64encode(gzip.compress(raw, compresslevel=6, mtime=0)).decode('ascii')


def generate(router, folder):
    city = json.loads((folder / 'chicago.json').read_bytes())
    walk = json.loads((folder / 'walk.json').read_bytes())
    locations = {p['id']: p['point'] for p in city['places']}
    for b in city['buildings']:
        if b['name'] in sights:
            locations.setdefault(b['id'], b['anchor'])
    for key, entrance in zip(icons, walk['entrances']):
        locations[key] = entrance['point']

    def leg(a, b):
        if a == b:
            return None
        try:
            result = router.route({'costing': 'pedestrian', 'directions_type': 'none',
                                   'locations': [dict(lon=x, lat=y) for x, y in [a, b]]})
        except RuntimeError:
            return None
        route = result['trip']['legs'][0]
        points = decode_polyline(route['shape'])
        stats = route['summary']
        if len(points) < 2 or stats['time'] <= 0:
            return None
        # Reject distant snaps. These paths are walking estimates, not door-to-door directions.
        for origin, snap in [(a, points[0]), (b, points[-1])]:
            if math.hypot((origin[0]-snap[0])*83000, (origin[1]-snap[1])*111100) > 65:
                return None
        return [round(stats['time']), round(stats['length']*1000), route['shape']]

    rows = []
    count = 0
    for i, a in enumerate(locations.values()):
        row = [leg(a, b) for b in locations.values()]
        count += sum(1 for r in row if r)
        rows.append(encode(row))
        if i % 25 == 0:
            print('Routed', i+1, 'of', len(locations), flush=True)
    data = dict(engine='Valhalla '+valhalla.__version__, sha256=city['sha256'],
                ids=list(locations), rows=rows, count=count)
    (folder / 'pedestrian.json').write_text(json.dumps(data, separators=(',', ':')), encoding='utf-8')
    print(count, 'walking routes')
