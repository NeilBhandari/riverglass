"""Extend the existing on-demand guide using the same Chicago OSM snapshot."""
import gzip
import hashlib
import json
from pathlib import Path
import sys
import osmium

root = Path(__file__).resolve().parents[1]
manifest = root / 'src/data/citywide.json'
folder = root / 'public/riverglass-city'
source = Path(sys.argv[1])
meta = json.loads(manifest.read_bytes())
if hashlib.sha256(source.read_bytes()).hexdigest() != meta['pbf']:
    raise ValueError('Use the same Chicago extract as the map')
old = folder / meta['guide']
guide = json.loads(gzip.decompress(old.read_bytes()))
for row in guide.values():
    del row[4:]
for e in osmium.FileProcessor(str(source)).with_filter(osmium.filter.KeyFilter('opening_hours')):
    key = ('node/' if e.is_node() else 'way/' if e.is_way() else 'relation/') + str(e.id)
    if key in guide and guide[key][1] != 'area':
        hours = e.tags.get('opening_hours', '').strip()
        if hours and len(hours) <= 512:
            guide[key].append(hours)
raw = json.dumps(guide, ensure_ascii=False, separators=(',', ':')).encode()
packed = gzip.compress(raw, compresslevel=7, mtime=0)
name = 'guide-' + hashlib.sha256(packed).hexdigest()[:16] + '.bin'
(folder / name).write_bytes(packed)
manifest.write_bytes(manifest.read_bytes().replace(meta['guide'].encode(), name.encode()))
print(sum(len(v) == 5 for v in guide.values()), 'hours, bytes', old.stat().st_size, '->', len(packed), name)
if old.name != name:
    print('Superseded guide', old.name)
