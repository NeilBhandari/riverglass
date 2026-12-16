"""Offline OSM to compact WGS84 layers. Run with a local XML map export."""
import hashlib, json, re, sys
from pathlib import Path
from xml.etree import ElementTree
from shapely.geometry import Polygon, Point, LineString, box, mapping
from shapely.ops import linemerge, unary_union
from shapely import make_valid

OUT = Path(__file__).resolve().parents[1] / 'src' / 'data'
BOUNDS = (-87.6322, 41.8842, -87.6197, 41.8937)
expanded = '--expanded' in sys.argv[2:]
if expanded:
    from clip import BOUNDS
    from shapely.strtree import STRtree
wide = '--neighborhoods' in sys.argv
if wide:
    from clip import NEIGHBORHOODS as BOUNDS
area = box(*BOUNDS)
# Render additional streets around the building district. Perimeter destinations
# can sit across the road from their nearest usable pedestrian connection.
west, south, east, north = BOUNDS
ground = box(west-.00145, south-.00108, east+.00145, north+.00108) if expanded else area
source = Path(sys.argv[1])
osm = ElementTree.parse(source).getroot()
def tags(e):
    return {t.get('k'): t.get('v') for t in e.findall('tag')}
def number(s):
    m = re.fullmatch(r'(\d+(?:\.\d+)?)\s*m?', s or '')
    return float(m[1]) if m else None
def pieces(g, kind):
    if g.is_empty: return []
    if g.geom_type == kind: return [g]
    return [p for sub in getattr(g, 'geoms', []) for p in pieces(sub, kind)]
def polygons(g):
    return [mapping(p)['coordinates'] for p in pieces(g,'Polygon') if p.area > 1e-12]

nodes = {e.get('id'):(float(e.get('lon')),float(e.get('lat'))) for e in osm.findall('node')}
ways = {e.get('id'):[nodes[n.get('ref')] for n in e.findall('nd')] for e in osm.findall('way')}
buildings, parts, water, greens, roads, trees, bridges = {}, [], [], [], [], [], []
pois = []
def place(e, pt):
    t = tags(e)
    kind = 'hotel' if t.get('tourism') == 'hotel' else t.get('amenity')
    if expanded:
        if not area.contains(Point(pt)): return
        # Preserve the old bookmark for the neighboring rental dock. The
        # fountain itself is now a different, separately searchable place.
        if e.tag=='node' and e.get('id')=='5104210322' and kind=='bicycle_rental':
            pois.append(dict(name=t['name']+' bike station',type=kind,point=pt,id='node/5104210322',site=''))
            return
        if t.get('tourism') in ('museum','gallery'): kind = t['tourism']
        if t.get('name') in ('Millennium Park','Maggie Daley Park','The Art Institute of Chicago',
                             'Cloud Gate','Crown Fountain','Jay Pritzker Pavilion','Chicago Cultural Center',
                             'The Merchandise Mart','Merchandise Mart','Willis Tower','The Rookery Building',
                             'Chicago Union Station','Buckingham Fountain','Pioneer Court','Daley Plaza',
                             'Union Station','Chicago French Market','Union Park','Old Water Tower',
                             'Chicago Water Tower','Newberry Library','Holy Name Cathedral','Water Tower Place',
                             'Harold Washington Library Center','The Old Post Office','Fourth Presbyterian Church',
                             'Second City','The Second City','Greektown','Navy Pier','Oak Street Beach',
                             'Chicago History Museum','Gold Coast','900 North Michigan','Maxwell Street Market',
                             'Lincoln Park Zoo','United Center','Adler Planetarium','Shedd Aquarium',
                             'Field Museum','Soldier Field','National Museum of Mexican Art','Wicker Park',
                             'Chinatown Square','North Avenue Beach','Ping Tom Memorial Park','Grant Park',
                             'Ohio Street Beach','Wintrust Arena','Museum Campus','Chinatown','Pilsen',
                             'Ukrainian Village','Lincoln Park','Northerly Island','McCormick Place Convention Center'):
            if t.get('highway') or t.get('railway') or t.get('public_transport'): return
            if t.get('amenity') in ('bicycle_rental','parking','ferry_terminal') or t.get('tourism')=='information': return
            kind = 'park' if t.get('leisure')=='park' else kind if kind=='museum' else 'landmark'
    if kind not in ('hotel','restaurant','cafe','theatre','arts_centre','museum','gallery','park','landmark') or not t.get('name'): return
    u = t.get('website') or t.get('contact:website') or ''
    pois.append(dict(name=t['name'], type=kind, point=pt, id=e.tag+'/'+e.get('id'),
                     site=u if u.startswith('https://') else ''))
# Retain only for the intermediate routing build. Large venues sometimes
# have a label far from the nearest street even with paths at their edge.
access_shapes = {}
def feature(e, g):
    t = tags(e)
    key = e.tag+'/'+e.get('id')
    if g.is_empty or not g.intersects(ground): return
    if expanded and not t.get('building') and t.get('name') and (
            t.get('leisure') in ('park','garden') or t.get('name') in ('Cloud Gate','Buckingham Fountain','Navy Pier','Lincoln Park Zoo','Chinatown Square','North Avenue Beach','Ohio Street Beach','Northerly Island','McCormick Place Convention Center')):
        clipped=g.intersection(area)
        if not clipped.is_empty: place(e,tuple(clipped.representative_point().coords[0]))
    if wide and t.get('name') and area.intersects(g) and (
            t.get('leisure')=='park' or t.get('tourism') in ('zoo','museum','aquarium','attraction') or
            t.get('natural')=='beach' or t.get('amenity')=='exhibition_centre' or t.get('name') in ('Wintrust Arena','Buckingham Fountain')):
        access_shapes[key] = polygons(g.intersection(area))
    if t.get('natural') == 'water' and (t.get('water')=='river' or wide and t.get('water') in ('fountain','pond','lake','lagoon','harbour','canal','basin','reservoir')):
        water.extend(polygons(g.intersection(ground)))
    if t.get('man_made') == 'bridge': bridges.extend(polygons(g.intersection(ground)))
    if t.get('leisure') in ('park','garden') or t.get('landuse') in ('grass','recreation_ground','flowerbed') or t.get('natural') in ('wood','grassland','scrub'):
        greens.extend(polygons(g.intersection(ground)))
    if t.get('location') == 'underground' or t.get('building') in ('no','roof','train_station','construction'): return
    if t.get('building') and area.contains(g.centroid) and g.area > 1.5e-9:
        buildings[key]=(t,g,[])
        place(e,tuple(g.representative_point().coords[0]))
    elif t.get('building:part') and t['building:part']!='no':
        parts.append((key,t,g))

for e in osm.findall('node'):
    t=tags(e)
    pt=nodes[e.get('id')]
    if not area.contains(Point(pt)): continue
    if t.get('natural')=='tree': trees.append(pt)
    place(e,pt)
for e in osm.findall('way'):
    t=tags(e)
    line=ways[e.get('id')]
    if len(line)<2: continue
    if len(line)>3 and line[0]==line[-1]:
        feature(e,make_valid(Polygon(line)))
    hw=t.get('highway')
    if not hw or hw in ('elevator','proposed','construction','platform','corridor') or t.get('indoor')=='yes': continue
    if t.get('tunnel') or t.get('layer','0').startswith('-') or t.get('location')=='underground': continue
    for l in pieces(LineString(line).intersection(ground),'LineString'):
        roads.append([hw, number(t.get('width')), bool(t.get('bridge') and t['bridge']!='no'),list(l.coords)])
for e in osm.findall('relation'):
    t=tags(e)
    if wide and e.get('id')=='1205149':
        # Lake Michigan continues far beyond the clip. Split the ground at
        # its mapped shoreline and keep the portions along the eastern edge.
        from shapely.ops import polygonize
        parts_of_shore = [ways[m.get('ref')] for m in e.findall('member')
                          if m.get('role')=='outer' and m.get('ref') in ways]
        shore = linemerge(parts_of_shore).intersection(ground)
        lake = [p for p in polygonize(unary_union([ground.boundary,shore]))
                if p.bounds[2]==ground.bounds[2] and p.bounds[0]>ground.bounds[0]]
        assert lake and sum(p.area for p in lake)<ground.area*.4 and not any(p.contains(Point(-87.63,41.88)) for p in lake)
        for part in lake: water.extend(polygons(part))
        continue
    if t.get('type')!='multipolygon': continue
    if not any(k in t for k in ['building','natural','leisure','landuse','building:part','tourism']): continue
    rings = {}
    for role in ['outer','inner']:
        paths=[ways[m.get('ref')] for m in e.findall('member') if m.get('role')==role and m.get('ref') in ways]
        rings[role]=[]
        for l in pieces(linemerge(paths),'LineString') if paths else []:
            # The closing reach of r13730103 is east of this extract.
            # Only close it if the entire missing edge is outside the area.
            if l.is_ring or (t.get('water')=='river' and min(l.coords[0][0],l.coords[-1][0])>BOUNDS[2]):
                rings[role].append(make_valid(Polygon(l.coords)))
    if rings['outer']: feature(e,unary_union(rings['outer']).difference(unary_union(rings['inner'])))

# Match real OSM building parts by footprint overlap. Preserve the parent identity.
owners={}
for e in osm.findall('relation'):
    if tags(e).get('type')!='building': continue
    outline=next((m.get('ref') for m in e.findall('member') if m.get('role')=='outline'),None)
    if outline and 'way/'+outline in buildings:
        for m in e.findall('member'):
            if m.get('role')=='part': owners['way/'+m.get('ref')]='way/'+outline
if expanded:
    keys = list(buildings)
    index = STRtree([buildings[k][1] for k in keys])
for key,t,g in parts:
    if key in owners:
        buildings[owners[key]][2].append((key,t,g))
        continue
    nearby = (keys[i] for i in index.query(g, predicate='intersects')) if expanded else (k for k,(_,b,_) in buildings.items() if b.intersects(g))
    overlap,parent=max([(g.intersection(buildings[k][1]).area/max(g.area,1e-20),k) for k in nearby],default=(0,None))
    if overlap>.7: buildings[parent][2].append((key,t,g))

def volume(key,t,g):
    h=number(t.get('height'))
    lv=number(t.get('building:levels'))
    base=number(t.get('min_height')) or 3*(number(t.get('building:min_level')) or 0)
    return dict(id=key, height=h, levels=lv, base=base, anchor=tuple(g.representative_point().coords[0]), rings=polygons(g))
records=[]
for key,(t,g,subs) in buildings.items():
    body=volume(key,t,g)
    subvols=[volume(k,st,sg) for k,st,sg in subs if number(st.get('height')) or number(st.get('building:levels'))]
    address=' '.join(filter(None,[t.get('addr:housenumber'),t.get('addr:street')]))
    records.append(dict(**body, name=t.get('name',''),address=address,kind=t['building'],
                        center=tuple(g.representative_point().coords[0]), parts=subvols))
data=dict(origin=[-87.62595,41.88895],bounds=BOUNDS,sha256=hashlib.sha256(source.read_bytes()).hexdigest(),
          buildings=records,water=water,greens=greens,trees=trees,roads=roads,bridges=bridges,places=pois)
if expanded:
    # Keep the newer downtown POIs so saved trips still open with a regional snapshot.
    core = json.loads((OUT/'pedestrian.json').read_bytes())
    legacy = Path(sys.argv[sys.argv.index('--expanded')+1])
    if hashlib.sha256(legacy.read_bytes()).hexdigest() != core['sha256']:
        raise ValueError('Expected the original downtown OSM extract')
    missing=set(core['ids'])-set(buildings)-{p['id'] for p in pois}
    for e in ElementTree.parse(legacy).getroot().findall('node'):
        if 'node/'+e.get('id') in missing: place(e,(float(e.get('lon')),float(e.get('lat'))))
    data['coreSha256']=core['sha256']
    data['groundBounds']=ground.bounds
    assert not set(core['ids'])-set(buildings)-{p['id'] for p in pois}
assert water and all(any(b['id']==k for b in records) for k in ['way/124873919','way/147399567','relation/17460539','way/150407241'])
destination = Path(sys.argv[sys.argv.index('--neighborhoods')+1]) if wide else OUT/'chicago.json'
if wide: data['accessShapes'] = access_shapes
destination.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),encoding='utf8')
print({k:len(v) for k,v in data.items() if isinstance(v,list)})
print('Hotels',sum(p['type']=='hotel' for p in pois))
for b in records:
    if not expanded and b['parts']:print(b['name'],b['id'],b['height'],b['levels'],[v['height'] or (v['levels'] or 0)*3 for v in b['parts']])
