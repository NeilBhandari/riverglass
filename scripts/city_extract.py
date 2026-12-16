"""Stream city features and a routing apron from a BBBike Chicago PBF.
Intermediate files go to a separate build directory, never to the app.
"""

from pathlib import Path
import json, sys, hashlib
import osmium as o
import shapely as g
from shapely.ops import polygonize, unary_union, linemerge

source, out = map(Path, sys.argv[1:3])
out.mkdir(exist_ok=True, parents=True)
data = Path(__file__).resolve().parents[1] / "src/data"
legacy = json.loads((data / "chicago.json").read_bytes())
existing = json.loads((data / "neighborhoods.json").read_bytes())
old = {b[0] for t in existing["tiles"].values() for b in t["boxes"]} | {
    b["id"] for b in legacy["buildings"]
}
known = {p["id"] for p in legacy["places"]}


def pack(obj):
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False)


def dump(name, obj):
    (out / name).write_text(pack(obj), encoding="utf8")


def relations():
    ids = {}
    restrictions = []
    complex_ways = {}
    keep = set()
    for rel in o.FileProcessor(source, o.osm.RELATION):
        tags = dict(rel.tags)
        if rel.id == 122604:
            ids = {m.ref: m.role for m in rel.members if m.type == "w"}
        if tags.get("type") == "restriction":
            restrictions.append([tags, {m.role: m.ref for m in rel.members}])
        if tags.get("type") == "multipolygon" and (
            rel.id == 1205149
            or set(tags) & {"building", "natural", "leisure", "landuse", "tourism", "man_made"}
        ):
            members = [(m.ref, m.role) for m in rel.members if m.type == "w"]
            complex_ways[rel.id] = [tags, members]
            keep.update(i for i, role in members)
    pieces = {"outer": [], "inner": []}
    for w in (
        o.FileProcessor(source)
        .with_locations()
        .with_filter(o.filter.EntityFilter(o.osm.WAY))
        .with_filter(o.filter.IdFilter(list(ids)))
    ):
        pieces[ids[w.id]].append([(n.lon, n.lat) for n in w.nodes])
    outer, inner = [unary_union(list(polygonize(pieces[k]))) for k in ("outer", "inner")]
    city = outer.difference(inner)
    if not city.is_valid or not 0.063 < city.area < 0.068 or not city.contains(g.Point(-87.907, 41.975)):
        raise ValueError("Incomplete Chicago boundary")
    dump("rules.json", restrictions)
    dump("boundary.json", g.geometry.mapping(city))
    return city, complex_ways, keep


city, complex_ways, keep = relations()
# Preserve connecting streets and train approaches where the city is narrow.
apron = city.buffer(0.015).union(g.box(-87.92, 41.961, -87.80, 41.994))
g.prepare(city)
g.prepare(apron)
center = g.box(*legacy["bounds"])
base = g.box(*legacy["groundBounds"])
g.prepare(base)
print("Chicago", city.bounds, flush=True)
places = []


def place(id, t, x, y, shape=None):
    name = t.get("name")
    if not name or id in known or not g.contains_xy(city, x, y):
        return
    if g.contains_xy(center, x, y):
        return
    a = t.get("amenity")
    tu = t.get("tourism")
    kind = None
    if tu in ("hotel", "gallery", "museum"):
        kind = tu
    elif a in ("cafe", "restaurant", "theatre", "arts_centre"):
        kind = a
    elif t.get("leisure") == "park":
        kind = "park"
    elif (
        t.get("place") in ("neighbourhood", "suburb", "quarter")
        or t.get("leisure") in ("stadium", "nature_reserve")
        or t.get("natural") == "beach"
        or tu in ("attraction", "zoo", "aquarium", "viewpoint")
        or t.get("historic") in ("monument", "memorial")
        or t.get("amenity") == "university"
    ):
        kind = "landmark"
    elif name in (
        "Wrigley Field",
        "Guaranteed Rate Field",
        "Rate Field",
        "Frederick C. Robie House",
        "The University of Chicago",
        "Garfield Park Conservatory",
        "Chicago Botanic Garden",
        "The Chicago Theatre",
        "Chicago Midway International Airport",
        "Chicago O'Hare International Airport",
    ):
        kind = "landmark"
    if kind:
        u = t.get("website", "")
        places.append([id, name, kind, [x, y], u if u.startswith("https://") else "", shape])


with (out / "node.jsonl").open("w", encoding="utf8") as f:
    for n in o.FileProcessor(source, o.osm.NODE).with_filter(
        o.filter.KeyFilter(
            "name",
            "highway",
            "barrier",
            "crossing",
            "access",
            "foot",
            "vehicle",
            "motorcar",
            "motor_vehicle",
            "bicycle",
        )
    ):
        t = dict(n.tags)
        if "name" in t:
            place("node/" + str(n.id), t, n.lon, n.lat)
        if t.keys() & {
            "highway",
            "barrier",
            "crossing",
            "access",
            "foot",
            "vehicle",
            "motorcar",
            "motor_vehicle",
            "bicycle",
        }:
            print(pack([n.id, t]), file=f)
print("Node tags and places", len(places), flush=True)
# Keep a bounded working set by spooling individual geometries to disk.
members = {}
with (out / "highways.jsonl").open("w", encoding="utf8") as roads, (out / "features.jsonl").open(
    "w", encoding="utf8"
) as scene:
    count = 0
    for w in o.FileProcessor(source).with_locations().with_filter(o.filter.EntityFilter(o.osm.WAY)):
        ref = w.id
        if len(w.nodes) < 2:
            continue
        if ref not in keep and not w.tags:
            continue
        t = dict(w.tags)
        if ref not in keep and not t.keys() & {
            "building",
            "highway",
            "natural",
            "landuse",
            "leisure",
            "man_made",
            "name",
        }:
            continue
        if not w.nodes[0].location.valid():
            continue
        x, y = w.nodes[0].lon, w.nodes[0].lat
        if ref not in keep and not g.contains_xy(apron, x, y):
            continue
        nodes = [(n.ref, n.lon, n.lat) for n in w.nodes if n.location.valid()]
        if len(nodes) != len(w.nodes):
            continue
        if "highway" in t:
            print(pack([ref, t, nodes]), file=roads)
        points = [(x, y) for _, x, y in nodes]
        if ref in keep:
            members[ref] = points
        if w.is_closed() and len(points) >= 4:
            if "building" in t and "way/" + str(ref) in old:
                continue
            if not t.keys() & {
                "building",
                "natural",
                "landuse",
                "leisure",
                "man_made",
                "tourism",
                "amenity",
            }:
                continue
            print(pack([ref, t, [points]]), file=scene)
            count += 1
            if count % 200000 == 0:
                print("Outlines", count, flush=True)
    for id, (tags, refs) in complex_ways.items():
        if "relation/" + str(id) in old:
            continue
        lines = [members[i] for i, role in refs if role != "inner" and i in members]
        if not lines:
            continue
        if id == 1205149:
            limit = g.box(-87.7, 41.64, -87.51, 42.04)
            shore = linemerge(lines).intersection(limit)
            lakes = [
                p
                for p in polygonize(unary_union([limit.boundary, shore]))
                if p.bounds[2] == limit.bounds[2] and p.bounds[0] > limit.bounds[0]
            ]
            lake = unary_union(lakes).difference(base).simplify(0.00002)
            dump(
                "lake.json",
                [
                    g.geometry.mapping(p)["coordinates"]
                    for p in g.get_parts(lake)
                    if p.geom_type == "Polygon"
                ],
            )
            continue
        outer = unary_union([g.make_valid(p) for p in polygonize(lines)])
        if outer.is_empty or not apron.intersects(outer):
            continue
        inner = unary_union(
            [
                g.make_valid(p)
                for p in polygonize([members[i] for i, role in refs if role == "inner" and i in members])
            ]
        )
        for poly in g.get_parts(outer.difference(inner)):
            if poly.geom_type == "Polygon":
                print(pack([-id, tags, g.geometry.mapping(poly)["coordinates"]]), file=scene)
dump("nodes.json", places)
dump("source.json", dict(pbf=hashlib.sha256(source.read_bytes()).hexdigest(), base=legacy["sha256"]))
print("Extracted", count, "features", flush=True)
