"""Extract central Chicago and a routing buffer from a BBBike Chicago PBF."""
import hashlib
from pathlib import Path
import sys
import osmium as osm

# Main branch, West Loop edge, Loop and River North through Chicago Avenue.
BOUNDS = (-87.6402, 41.8779, -87.6152, 41.8969)

# Ashland Avenue through the Loop, Roosevelt Road through North Avenue.
NEIGHBORHOODS = (-87.6681, 41.8665, -87.6152, 41.9115)

def clip(source, output, bounds=BOUNDS):
    west, south, east, north = bounds
    tracker = osm.IdTracker()
    for node in osm.FileProcessor(source, osm.osm.NODE):
        if (west - .0036 <= node.lon <= east + .0036 and
                south - .0027 <= node.lat <= north + .0027):
            tracker.add_node(node.id)
    print('Buffer nodes', len(tracker.node_ids()), flush=True)
    for way in osm.FileProcessor(source, osm.osm.WAY).with_filter(tracker.contains_filter()):
        tracker.add_way(way.id)
    print('Ways', len(tracker.way_ids()), flush=True)
    for rel in osm.FileProcessor(source, osm.osm.RELATION).with_filter(tracker.contains_filter()):
        if rel.tags.get('type') in ('multipolygon', 'building', 'restriction'):
            tracker.add_relation(rel.id)
    tracker.complete_backward_references(source, 1)
    with osm.SimpleWriter(output) as out:
        for obj in osm.FileProcessor(source).with_filter(tracker.id_filter()):
            out.add(obj)
    print('PBF SHA256',hashlib.sha256(Path(source).read_bytes()).hexdigest())
    print('Clip SHA256', hashlib.sha256(Path(output).read_bytes()).hexdigest())

if __name__ == '__main__':
    clip(sys.argv[1], sys.argv[2], NEIGHBORHOODS if '--neighborhoods' in sys.argv else BOUNDS)
