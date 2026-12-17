"""Enrich public Chicago venues from the same pinned OSM snapshot as the map.
Run after city_areas.py. Never infer hours, events, prices or ticket inventory.
"""
import hashlib
import json
import sys
from pathlib import Path
from collections import Counter
import osmium as o
import shapely as g

source, out, area_file = map(Path, sys.argv[1:4])
data = Path(__file__).resolve().parents[1] / "src/data"
read = lambda path: json.loads(path.read_bytes())
assert hashlib.sha256(source.read_bytes()).hexdigest() == read(out / "source.json")["pbf"]
city = g.geometry.shape(read(out / "boundary.json"))
g.prepare(city)
polys, names = [], []
for feature in read(area_file)["features"]:
    polys.append(g.geometry.shape(feature["geometry"]))
    names.append(feature["properties"]["community"].title().replace("O'Hare", "O’Hare")
                 .replace("Mckinley", "McKinley").replace("Ohare", "O’Hare"))
assert set(names) == set(read(data / "areas.json"))
tree = g.STRtree(polys)
directory = {}
known = {p["id"]: p["point"] for p in read(data / "chicago.json")["places"]}
known.update({p[0]:p[3] for p in read(out / "places.json")})

def area(pt):
    matches = tree.query(g.Point(pt), predicate="intersects")
    return names[matches[0]] if len(matches) else ""

def t_name(tags):
    return (tags.get("name","")+" "+tags.get("music","")).lower()

def kind(tags):
    a = tags.get("amenity","")
    t = tags.get("tourism","")
    l = tags.get("leisure","")
    if t in ("hotel","motel","hostel","guest_house","museum","gallery","zoo","aquarium","theme_park","attraction","viewpoint"):
        return t
    if a in ("bar","nightclub","pub") and "jazz" in t_name(tags): return "jazz"
    if a in ("bar","nightclub","pub") and "blues" in t_name(tags): return "blues"
    if a=="nightclub": return "nightclub"
    if a=="pub" and tags.get("cuisine"): return "pub"
    if a in ("cafe","restaurant","food_court","fast_food","ice_cream","theatre","arts_centre","cinema","music_venue","planetarium","boat_rental"):
        return a
    if tags.get("live_music")=="yes" and a in ("bar","pub","nightclub"): return "music_venue"
    if l in ("escape_game","bowling_alley","miniature_golf","ice_rink","water_park","amusement_arcade","trampoline_park","dance","stadium","nature_reserve"):
        return l
    if l=="garden" and tags.get("garden:type") in ("botanical","public","Japanese","japanese"): return "garden"
    if tags.get("sport")=="climbing" and l=="sports_centre": return "climbing"
    if tags.get("natural")=="beach": return "beach"
    if tags.get("historic") in ("monument","fort","castle","ship","ruins","railway_station"): return "historic"
    if tags.get("tourism")=="artwork" and tags.get("artwork_type") in ("mural","sculpture","statue","installation"): return "artwork"
    if tags.get("shop") in ("bakery","ice_cream","coffee"): return tags["shop"]
    if tags.get("office")=="tour_operator" or tags.get("tourism")=="tour_operator": return "tour_operator"
    if tags.get("amenity")=="marketplace": return "market"
    if tags.get("place") in ("suburb","neighbourhood","quarter"): return "area"
    if l=="park": return "park"
    return ""

def field(value, limit):
    return " ".join(value.replace("<","").replace(">","").split())[:limit]

def collect(id,t,pt,ring=None):
    label=field(t.get("name",""),120)
    if not label or not g.contains_xy(city,*pt) or t.get("access") in ("private","no") or any(t.get(k)=="yes" for k in ("abandoned","disused","demolished","vacant")):
        return
    typ=kind(t)
    if not typ and id not in known: return
    address=" ".join(t.get(k,"") for k in ("addr:housenumber","addr:street")).strip()
    cuisine=t.get("cuisine","").replace("_"," ").replace("; ", ";").replace(";",", ")
    detail=[area(pt),typ,field(cuisine,74),field(address,110)]
    if not detail[0]: return
    directory[id]=detail
    if id not in known and typ and typ!="area":
        extra.append([id,label,typ,pt,"",ring])

extra=[]
# Process only named nodes and ways. The original catalog supplies complex relations.
for e in (o.FileProcessor(source).with_locations().with_filter(o.filter.EntityFilter(o.osm.NODE | o.osm.WAY))
          .with_filter(o.filter.KeyFilter("name"))):
    id=("node/" if e.is_node() else "way/")+str(e.id)
    t=dict(e.tags)
    if id in known:
        collect(id,t,known[id])
    elif kind(t):
        if e.is_node():
            collect(id,t,[e.lon,e.lat])
        elif e.is_closed() and len(e.nodes)>3:
            ring=[(n.lon,n.lat) for n in e.nodes if n.location.valid()]
            if len(ring)>3:
                pt=g.Polygon(ring).representative_point()
                collect(id,t,[pt.x,pt.y],ring)
for id,pt in known.items():
    if id not in directory: directory[id]=[area(pt),"","",""]
print(len(known),len(extra),Counter(row[2] for row in extra),flush=True)
(out / "guide.json").write_text(json.dumps([extra,directory],ensure_ascii=False,separators=(",",":")),encoding="utf8")
