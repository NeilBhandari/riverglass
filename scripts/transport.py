"""Build bounded road and train data. Python 3.12 + SciPy. See README for input sources."""
import hashlib
import json
import sys
from pathlib import Path
from xml.etree import ElementTree
import numpy as np
from scipy.spatial import cKDTree
from scipy.sparse import csr_matrix
from timetable import timetable
from street_access import road_speeds, forbidden

out = Path(__file__).resolve().parents[1] / 'src' / 'data'
city = json.loads((out / 'chicago.json').read_bytes())
walk = json.loads((out / 'streets.json').read_bytes())
west, south, east, north = city['groundBounds']
osm, gtfs = map(Path, sys.argv[1:3])
assert walk['sha256'] == city['sha256']
if str(osm) != '--rail-only':
    assert hashlib.sha256(osm.read_bytes()).hexdigest() == city['sha256']
def save(name, obj):
    obj['sha256'] = city['sha256']
    obj['anchorHash'] = hashlib.sha256('\n'.join(walk['anchors']).encode()).hexdigest()
    data = json.dumps(obj, separators=(',', ':'), ensure_ascii=False)
    (out / (name+'.json')).write_bytes(data.encode())
    print(name, len(data), flush=True)

def metric(coords):
    return np.array(coords) * [83000,111100]

foot = np.reshape(walk['points'], (-1,2)) / 1e7
anchors = np.array(list(walk['anchors'].values()))

def roads():
    root = ElementTree.parse(osm).getroot()
    def tags(item):
        return {t.get('k'): t.get('v') for t in item.findall('tag')}
    # A movable bridge's approach gates are normally open for road traffic.
    # Only exempt those gates and still respect explicit access restrictions.
    ends=set()
    for way in root.findall('way'):
        if way.find("tag[@k='bridge'][@v='movable']") is not None:
            nd=way.findall('nd')
            ends.update((nd[0].get('ref'),nd[-1].get('ref')))
    bridge_approach=set()
    for way in root.findall('way'):
        if way.find("tag[@k='highway']") is None: continue
        refs=[n.get('ref') for n in way.findall('nd')]
        if refs and (refs[0] in ends or refs[-1] in ends):
            if refs[0] in ends: bridge_approach.update(refs[:5])
            if refs[-1] in ends: bridge_approach.update(refs[-5:])
    nodes, lights, blocked = {}, set(), {}
    for node in root.findall('node'):
        x,y = float(node.get('lon')),float(node.get('lat'))
        if not (west<=x<=east and south<=y<=north): continue
        k = node.get('id')
        nodes[k] = (x,y)
        t = tags(node)
        if t.get('highway')=='traffic_signals': lights.add(k)
        mask = forbidden(t)
        if t.get('barrier') in ('fence','wall','block','bollard','cycle_barrier','gate') or (t.get('barrier')=='lift_gate' and k not in bridge_approach):
            mask |= 1
            if t['barrier'] in ('wall','fence','block'): mask |= 2
        if mask: blocked[k]=mask
    links, ways, vertex = [], {}, {}
    def num(k):
        return vertex.setdefault(k,len(vertex))
    for way in root.findall('way'):
        t = tags(way)
        profile = road_speeds(t)
        if not profile: continue
        speed,bike,cost,forward,bicycle = profile
        refs = [n.get('ref') for n in way.findall('nd')]
        for a,b in zip(refs,refs[1:]):
            if a not in nodes or b not in nodes or a==b: continue
            barred = blocked.get(a,0)|blocked.get(b,0)
            for u,v,reverse in ((a,b,False),(b,a,True)):
                def allows(one):
                    return one not in ('yes','true','1') if reverse else one!='-1'
                car = round(speed) if allows(forward) and not barred&1 else 0
                cycle = bike if allows(bicycle) and not barred&2 else 0
                if not car and not cycle: continue
                wayid = ways.setdefault(way.get('id'),len(ways))
                links.append([num(u),num(v),car,cycle,cost,wayid])
    rules=[]
    for rel in root.findall('relation'):
        t=tags(rel)
        if t.get('type')!='restriction': continue
        ref={item.get('role'):item.get('ref') for item in rel.findall('member')}
        if ref.get('via') not in vertex or ref.get('from') not in ways or ref.get('to') not in ways: continue
        for mode,tag in [(1,'motorcar'),(2,'bicycle')]:
            value=t.get('restriction:'+tag,t.get('restriction',''))
            if tag in t.get('except','') or not value.startswith(('no_','only_')): continue
            rules.append([vertex[ref['via']],ways[ref['from']],ways[ref['to']],mode,int(value.startswith('only_')),int(value=='no_u_turn')])
    points=[nodes[k] for k in vertex]
    packed=[]
    for mode in (2,3):
        # Select the closest point in the main strongly connected component.
        from scipy.sparse.csgraph import connected_components
        a,b=zip(*[(r[0],r[1]) for r in links if r[mode]])
        graph=csr_matrix((np.ones(len(a)),(a,b)),shape=(len(points),len(points)))
        _,labels=connected_components(graph,directed=True,connection='strong')
        ids=np.flatnonzero(labels==np.bincount(labels).argmax())
        dist,nearest=cKDTree(metric(points)[ids]).query(metric(foot[anchors]))
        packed.append([int(ids[i]) if d<=(210 if mode==2 else 145) else -1 for d,i in zip(dist,nearest)])
    print('roads',len(points),len(links),len(rules),[len(a)-a.count(-1) for a in packed])
    save('roads',dict(points=[round(p*1e7) for xy in points for p in xy],links=sorted(links),
        lights=sorted(vertex[k] for k in lights if k in vertex),rules=rules,anchors=packed))

if __name__=='__main__':
    if str(osm)!='--rail-only': roads()
    save('rail',timetable(gtfs,city['groundBounds'],foot,np.reshape(walk['links'],(-1,3)),walk['signals'],anchors))
