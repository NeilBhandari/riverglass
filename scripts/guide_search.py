"""Extend the lazy Chicago guide with named, publicly mapped retail, craft
and activity venues. Run after venue_hours.py with the matching PBF,
Chicago boundary and community area GeoJSON. No API or per-theme overrides.
"""
from collections import Counter
import gzip
import hashlib
import json
from pathlib import Path
import sys
import osmium
import shapely as geo

root = Path(__file__).resolve().parents[1]
manifest = root / 'src/data/citywide.json'
folder = root / 'public/riverglass-city'
source, boundary, communities = map(Path, sys.argv[1:4])
meta = json.loads(manifest.read_bytes())
if hashlib.sha256(source.read_bytes()).hexdigest() != meta['pbf']:
    raise ValueError('Use the same Chicago extract as the map')
old = folder / meta['guide']
guide = {k: v for k, v in json.loads(gzip.decompress(old.read_bytes())).items()
         if not k.startswith('poi/')}
city = geo.geometry.shape(json.loads(boundary.read_bytes()))
geo.prepare(city)
areas = json.loads(communities.read_bytes())['features']
tree = geo.STRtree([geo.geometry.shape(a['geometry']) for a in areas])
names = [a['properties']['community'].title().replace("O'Hare", "O’Hare")
         .replace("Mckinley", "McKinley").replace("Ohare", "O’Hare") for a in areas]
assert set(names) == set(json.loads((root / 'src/data/areas.json').read_bytes()))


def clean(value, limit=120):
    return ' '.join(value.replace('<', '').replace('>', '').split())[:limit]


reader = osmium.FileProcessor(str(source)).with_locations().with_filter(
    osmium.filter.EntityFilter(osmium.osm.NODE | osmium.osm.WAY)).with_filter(
    osmium.filter.KeyFilter('name')).with_filter(
    osmium.filter.KeyFilter('shop', 'sport', 'leisure', 'club', 'craft'))
for e in reader:
    t = dict(e.tags)
    key = ('node/' if e.is_node() else 'way/') + str(e.id)
    if key in guide or t.get('access') in ('private', 'no', 'members', 'permit'):
        continue
    kind = t.get('shop') or t.get('leisure') or t.get('club') or t.get('craft') or t.get('sport')
    if not kind or kind in ('yes', 'no', 'vacant', 'disused', 'abandoned', 'closed', 'tobacco',
                            'cannabis', 'erotic', 'weapons', 'alcohol', 'e-cigarette', 'adult'):
        continue
    if any(t.get(k) == 'yes' for k in ('abandoned', 'vacant', 'disused', 'demolished')):
        continue
    if e.is_node():
        point = geo.Point(e.lon, e.lat)
    elif e.is_closed() and len(e.nodes) > 3:
        ring = [(n.lon, n.lat) for n in e.nodes if n.location.valid()]
        if len(ring) < 4:
            continue
        point = geo.Polygon(ring).representative_point()
    else:
        continue
    if not city.contains(point):
        continue
    matches = tree.query(point, predicate='intersects')
    if not len(matches):
        continue
    name = clean(t['name'])
    if not name:
        continue
    address = clean(' '.join(t.get(k, '') for k in ('addr:housenumber', 'addr:street')))
    hours = t.get('opening_hours', '').strip()
    features = clean(' '.join(t.get(k, '') for k in ('sport', 'craft', 'club', 'brand',
                     'shop', 'product', 'leisure')).replace('_', ' ').replace(';', ' '), 180)
    guide['poi/' + key] = [names[matches[0]], clean(kind, 55), features, address,
                           hours if len(hours) <= 512 else '', name,
                           str(round(point.x, 6)), str(round(point.y, 6))]

raw = json.dumps(guide, ensure_ascii=False, separators=(',', ':')).encode()
packed = gzip.compress(raw, compresslevel=7, mtime=0)
name = 'guide-' + hashlib.sha256(packed).hexdigest()[:16] + '.bin'
(folder / name).write_bytes(packed)
manifest.write_bytes(manifest.read_bytes().replace(meta['guide'].encode(), name.encode()))
print(sum(k.startswith('poi/') for k in guide), 'venues, bytes', old.stat().st_size,
      '->', len(packed), name, 'previous', old.name)

counts = Counter(row[1].replace('_', ' ') for row in guide.values())
types = sorted(k for k, n in counts.items() if n >= 3 and k and k.replace(' ', '').isalpha())
(root / 'worker/categories.json').write_bytes((json.dumps(types) + '\n').encode())
