"""Build a compact walk network. Only shared OSM nodes create connections."""
import json
import hashlib
import math
import sys
from collections import defaultdict
from pathlib import Path
from xml.etree import ElementTree

out = Path(__file__).resolve().parents[1]/'src'/'data'
# An optional larger scene replaces the downtown snapshot for neighborhood builds.
city = json.loads((Path(sys.argv[2]) if len(sys.argv)>2 else out/'chicago.json').read_bytes())
core = json.loads((out/'pedestrian.json').read_bytes())
source = Path(sys.argv[1])
assert hashlib.sha256(source.read_bytes()).hexdigest() == city['sha256']
root = ElementTree.parse(source).getroot()
def tags(e):
    return {t.get('k'): t.get('v') for t in e.findall('tag')}

west, south, east, north = city['groundBounds']
nodes = {}
blocked = set()
lights = set()
for node in root.findall('node'):
    k = node.get('id')
    t = tags(node)
    x, y = float(node.get('lon')), float(node.get('lat'))
    if not (west <= x <= east and south <= y <= north):
        continue
    nodes[k] = (x, y)
    if t.get('access') in ('no','private') or t.get('foot') in ('no','private') or t.get('barrier') in ('wall','fence'):
        blocked.add(k)
    if t.get('crossing')=='traffic_signals' or t.get('highway')=='traffic_signals':
        lights.add(k)

paths = {'footway', 'pedestrian', 'steps', 'path', 'living_street'}
roads = {'residential', 'service', 'unclassified', 'tertiary', 'secondary', 'primary'}
edges = defaultdict(dict)
for way in root.findall('way'):
    t = tags(way)
    hw = t.get('highway')
    if hw not in paths | roads: continue
    if t.get('access') in ('private','no','customers','delivery','permit','destination') and t.get('foot') not in ('yes','designated','permissive'): continue
    if t.get('foot') in ('private','no','use_sidepath') or t.get('indoor')=='yes' or t.get('area')=='yes' or 'construction' in t: continue
    if hw in roads and (t.get('sidewalk') in ('no','none','separate') or t.get('motorroad')=='yes'): continue
    if hw=='service' and t.get('service')!='alley': continue
    if hw in ('primary','secondary','tertiary') and t.get('sidewalk') not in ('yes','both','left','right'): continue
    if t.get('location')=='underground' or t.get('tunnel') not in (None,'no','building_passage'): continue
    penalty = 165 if hw=='steps' else 145 if hw in roads else 100
    refs = [n.get('ref') for n in way.findall('nd')]
    for a,b in zip(refs,refs[1:]):
        if a==b or a in blocked or b in blocked or a not in nodes or b not in nodes: continue
        if t.get('oneway:foot')!='-1': edges[a][b]=min(edges[a].get(b,999),penalty)
        if t.get('oneway:foot') not in ('yes','1','true'): edges[b][a]=min(edges[b].get(a,999),penalty)

# Restrict endpoints to the main, mutually reachable street network.
def reach(start,graph):
    seen=set()
    stack=[start]
    while stack:
        u=stack.pop()
        if u in seen: continue
        seen.add(u)
        stack.extend(graph.get(u,()))
    return seen

reverse=defaultdict(set)
for a in edges:
    for b in edges[a]: reverse[b].add(a)
unseen=set(edges)
main=set()
while len(unseen)>len(main):
    start=next(iter(unseen))
    component=reach(start,edges)&reach(start,reverse)
    unseen-=component
    if len(component)>len(main): main=component

index={k:i for i,k in enumerate(sorted(main,key=int))}
xy=[]
links=[]
buckets=defaultdict(list)
def meters(pt):
    return (pt[0]-city['origin'][0])*83000,(pt[1]-city['origin'][1])*111100

for node,i in index.items():
    pt=nodes[node]
    x,y=meters(pt)
    buckets[math.floor(x/80),math.floor(y/80)].append((x,y,i))
    xy.extend(round(v*10000000) for v in pt)
    for dest,cost in edges[node].items():
        if dest in index: links.extend([i,index[dest],cost])

def nearest(pt):
    x,y=meters(pt)
    bx,by=math.floor(x/80),math.floor(y/80)
    return min(((math.hypot(x-a,y-b),i) for ix in range(bx-2,bx+3) for iy in range(by-2,by+3)
                for a,b,i in buckets[ix,iy]),default=(math.inf,None))

# When a large venue's label is too far from the walking network, use
# an actual point on its boundary next to a public path. No synthetic edges.
if city.get('accessShapes'):
    from shapely.geometry import Polygon, Point
    from shapely.ops import nearest_points
    from shapely import STRtree
    points=[Point(nodes[k]) for k in index]
    tree=STRtree(points)
    for p in city['places']:
        shapes=city['accessShapes'].get(p['id'])
        if not shapes or nearest(p['point'])[0]<=65:continue
        options=[]
        for rings in shapes:
            edge=Polygon(rings[0]).exterior
            for i in tree.query(edge, predicate='dwithin',distance=.00065):
                end=nearest_points(edge,points[i])[0].coords[0]
                gap=math.dist(meters(end),meters(points[i].coords[0]))
                if gap<35:
                    options.append((gap*4+math.dist(meters(end),meters(p['point'])),end))
        if options:
            p['point']=min(options)[1]
    if len(sys.argv)>2:
        del city['accessShapes']
        Path(sys.argv[2]).write_text(json.dumps(city,ensure_ascii=False,separators=(',',':')),encoding='utf-8')

places={p['id']:(p['point'],p['name'],p['type']) for p in city['places']}
for b in city['buildings']:
    if b['name'] or b['id'] in core['ids']:
        places.setdefault(b['id'],(b['center'],b['name'],'building'))
anchors={}
for key,(point,name,kind) in places.items():
    dist,idx=nearest(point)
    if dist<=65:
        anchors[key]=idx
    elif kind in ('landmark','hotel','museum','park') or key in core['ids']:
        print('Unmatched',kind,key,name,round(dist,1))
result=dict(sha256=city['sha256'],points=xy,links=links,anchors=anchors,signals=[index[k] for k in index if k in lights])
(out/'streets.json').write_text(json.dumps(result,separators=(',',':')),encoding='utf-8')
print('Street nodes',len(index),'links',len(links)//3,'mapped endpoints',len(anchors),'out of',len(places))
print('Missing core anchors',len(set(core['ids'])-set(anchors)))
