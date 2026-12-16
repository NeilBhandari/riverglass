"""Build bounded road and train data. Python 3.12 + SciPy. See README for input sources."""
import csv
import hashlib
import io
import json
import math
import sys
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile
from bisect import bisect_left
import numpy as np
from scipy.spatial import cKDTree
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra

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
    denied = {'private','no','customers','delivery','destination','agricultural','permit','use_sidepath'}
    def forbidden(t):
        access = t.get('vehicle',t.get('access'))
        car = t.get('motorcar',t.get('motor_vehicle',access)) in denied
        bike = t.get('bicycle',access) in denied | {'dismount'}
        return int(car) + 2*int(bike)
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
    # Planning speeds in km/h, capped by any lower posted limit.
    speeds = dict(primary=27,secondary=23,tertiary=21,residential=17,service=10,
                  living_street=9,unclassified=17,trunk=34,motorway=44)
    paths = {'path','footway','pedestrian','cycleway'}
    links, ways, vertex = [], {}, {}
    def num(k):
        return vertex.setdefault(k,len(vertex))
    for way in root.findall('way'):
        t = tags(way)
        hw = t.get('highway','').removesuffix('_link')
        if hw not in set(speeds)|paths or t.get('area')=='yes' or t.get('indoor')=='yes' or 'construction' in t: continue
        if hw=='service' and t.get('service')!='alley': continue
        mask = forbidden(t)
        forward = t.get('oneway','yes' if hw=='motorway' or t.get('junction')=='roundabout' else 'no')
        bicycle = t.get('oneway:bicycle',forward)
        if any(v.startswith('opposite') for k,v in t.items() if k.startswith('cycleway')): bicycle='no'
        speed = speeds.get(hw,0)
        if mask & 1 or hw in paths: speed=0
        if t['highway'].endswith('_link'): speed=min(speed,19)
        raw = t.get('maxspeed','').lower()
        try: speed=min(speed,float(raw.split()[0])*(1.609 if 'mph' in raw else 1))
        except (IndexError,ValueError): pass
        bike = 15 if hw not in paths else 16 if hw=='cycleway' else 11
        if hw in ('trunk','motorway') or mask&2 or t.get('motorroad')=='yes': bike=0
        if hw in paths-{'cycleway'} and t.get('bicycle') not in ('yes','designated','permissive'): bike=0
        lane = any(k.startswith('cycleway') and v in ('lane','track','shared_lane','opposite_lane') for k,v in t.items())
        cost = 8 if hw=='cycleway' or lane else 14 if hw in ('primary','secondary') else 10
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

def rail():
    z=ZipFile(gtfs)
    def read(name):
        return csv.DictReader(io.TextIOWrapper(z.open(name+'.txt'),encoding='utf-8-sig'))
    def point(r,prefix='stop'):
        return float(r[prefix+'_lon']),float(r[prefix+'_lat'])
    def inside(xy):
        x,y=xy
        return west<=x<=east and south<=y<=north
    stops={r['stop_id']:r for r in read('stops')}
    routes={r['route_id']:r['route_long_name'].removesuffix(' Line') for r in read('routes') if r['route_type']=='1'}
    trips={r['trip_id']:r for r in read('trips') if r['route_id'] in routes}
    services={r['service_id'] for r in trips.values()}
    shapes=defaultdict(list)
    shape_ids={r['shape_id'] for r in trips.values()}
    for r in read('shapes'):
        if r['shape_id'] in shape_ids:
            shapes[r['shape_id']].append((float(r['shape_dist_traveled']),point(r,'shape_pt')))
    for pts in shapes.values(): pts.sort()
    times=defaultdict(list)
    def sec(hms):
        h,m,s=map(int,hms.split(':'))
        return (h*60+m)*60+s
    for r in read('stop_times'):
        if r['trip_id'] in trips:
            st=stops[r['stop_id']]['parent_station']
            times[r['trip_id']].append((int(r['stop_sequence']),st,sec(r['departure_time']),float(r['shape_dist_traveled']),r['pickup_type']))
    stations={}
    legs={}
    patterns=defaultdict(list)
    def station(id):
        return stations.setdefault(id,len(stations))
    for id,rows in times.items():
        t=trips[id]
        row=sorted(rows)
        run=[]
        previous=None
        def flush():
            if not run:return
            first=run[0][1]
            key=(t['service_id'],tuple((i,a-first,b-first) for i,a,b in run))
            patterns[key].append(first)
            run.clear()
        # Only consecutive in-bounds stops with a contiguous GTFS shape.
        for a,b in zip(row,row[1:]):
            if a[4]=='1' or a[2]>=b[2] or not all(st and inside(point(stops[st])) for st in (a[1],b[1])): continue
            shape=shapes[t['shape_id']]
            lo=bisect_left(shape,(a[3],))
            hi=bisect_left(shape,(b[3],))
            trace=[p for d,p in shape[lo:hi]]
            if not trace or any(not inside(p) for p in trace): continue
            u,v=station(a[1]),station(b[1])
            if u==v: continue
            key=(t['shape_id'],u,v,a[3],b[3])
            if key not in legs:
                pts=[point(stops[a[1]])]+trace+[point(stops[b[1]])]
                legs[key]=(len(legs),[u,v,routes[t['route_id']],[round(c*1e7) for p in pts for c in p]])
            if previous!=a:flush()
            run.append((legs[key][0],a[2],b[2]))
            previous=b
        flush()
    dates=defaultdict(set)
    parse=lambda ds: date.fromisoformat(ds)
    for r in read('calendar'):
        if r['service_id'] not in services:continue
        d=parse(r['start_date'])
        while d<=parse(r['end_date']):
            if r[list(r)[1+d.weekday()]]=='1': dates[d].add(r['service_id'])
            d+=timedelta(days=1)
    for r in read('calendar_dates'):
        if r['service_id'] in services:
            s=dates[parse(r['date'])]
            (s.add if r['exception_type']=='1' else s.discard)(r['service_id'])
    names=[[stops[k]['stop_name'],*point(stops[k])] for k in stations]
    print('train',len(names),len(legs),len(patterns),min(dates),max(dates),routes,flush=True)
    # Getting to and from a platform uses the directed walking graph.
    edges=np.reshape(walk['links'],(-1,3))
    a,b,penalty=edges.T
    length=np.linalg.norm(metric(foot[a])-metric(foot[b]),axis=1)
    lights=np.zeros(len(foot));lights[walk['signals']]=9
    seconds=length/np.where(penalty==165,.8,1.32)+lights[b]
    graph=csr_matrix((seconds,(a,b)),shape=(len(foot),len(foot)))
    gaps,nearest=cKDTree(metric(foot)).query(metric([s[1:] for s in names]))
    changes=dijkstra(graph,indices=nearest,limit=450)[:,nearest]+gaps[:,None]/1.32+gaps[None,:]/1.32
    transfers=[[[j,math.ceil(t)] for j,t in enumerate(row) if j!=i and t<=450] for i,row in enumerate(changes)]
    access=[]
    for g in (graph.T,graph):
        duration=dijkstra(g,indices=nearest,limit=1100)[:,anchors].T+gaps/1.32
        access.append([[[int(j),math.ceil(row[j])] for j in np.argsort(row)[:6] if row[j]<=1080 and gaps[j]<=130] for row in duration])
    print('walk access',max(gaps),[sum(bool(a) for a in table) for table in access])
    save('rail',dict(transfers=transfers,stations=names,nodes=nearest.tolist(),access=access,
        shapes=[v[1] for v in legs.values()],departures=[[s,path,sorted(set(deps))] for (s,path),deps in patterns.items()],
        dates={str(k):sorted(v) for k,v in sorted(dates.items())},feed=hashlib.sha256(gtfs.read_bytes()).hexdigest()))

if __name__=='__main__':
    if str(osm)!='--rail-only': roads()
    rail()
