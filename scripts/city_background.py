"""Rasterize the Chicago overview from local OSM layers for city-scale zooms."""

from pathlib import Path
import json, gzip, hashlib, io, sys
from PIL import Image, ImageDraw
import shapely as g
import osmium as o

out, pbf = map(Path, sys.argv[1:3])
root = Path(__file__).resolve().parents[1]
base = root / "public/riverglass-city"
dest = root / "src/data/citywide.json"
manifest = json.loads(dest.read_bytes())
src = json.loads((root / "src/data/chicago.json").read_bytes())
assert manifest["pbf"] == hashlib.sha256(pbf.read_bytes()).hexdigest()
# 24 metres per pixel, from 34 km west and 18 km north of the river.
side = 2048
edge = "#e0e6e3"
land = "#cbd6d3"
lake = "#73bdce"
img = Image.new("RGB", (side, side), edge)
draw = ImageDraw.Draw(img)


def pt(p):
    x, y = p
    return (
        round(((x + 87.62595) * 82994.65611147 + 34000) / 24),
        round(((41.88895 - y) * 111071.12769 + 18000) / 24),
    )


def fill(rings, color, background=land):
    for k, ring in enumerate(rings):
        if len(ring) > 2:
            draw.polygon(list(map(pt, ring)), fill=background if k else color)


boundary = Path(sys.argv[3]) if len(sys.argv) > 3 else out / "boundary.json"
city = g.geometry.shape(json.loads(boundary.read_bytes()))
fill(g.geometry.mapping(city.simplify(0.00003))["coordinates"], land, edge)
for name in ["greens", "water"]:
    for poly in src[name]:
        fill(poly, "#97be90" if name == "greens" else lake)
for key, (file, size) in manifest["sections"].items():
    body = json.loads(gzip.decompress((base / file).read_bytes()))
    for p in body["greens"]:
        fill(p, "#92ba90")
    for p in body["water"]:
        fill(p, lake)
# Follow the full mapped shoreline, including central Chicago.
ways = {}
for rel in o.FileProcessor(pbf, o.osm.RELATION).with_filter(o.filter.IdFilter([1205149])):
    ways = {m.ref for m in rel.members if m.role == "outer" and m.type == "w"}
shore = []
for w in (
    o.FileProcessor(pbf)
    .with_locations()
    .with_filter(o.filter.EntityFilter(o.osm.WAY))
    .with_filter(o.filter.IdFilter(list(ways)))
):
    if len(w.nodes) > 1:
        shore.append([(n.lon, n.lat) for n in w.nodes])
from shapely.ops import polygonize, linemerge, unary_union

limit = g.box(-87.71, 41.62, -87.40, 42.07)
for polygon in polygonize(unary_union([limit.boundary, linemerge(shore).intersection(limit)])):
    if polygon.bounds[2] == limit.bounds[2] and polygon.bounds[0] > limit.bounds[0]:
        fill(g.geometry.mapping(polygon)["coordinates"], lake)
arteries = []
for raw in (out / "highways.jsonl").open(encoding="utf8"):
    _, t, coords = json.loads(raw)
    hw = t.get("highway", "").removesuffix("_link")
    if (
        hw
        not in ("residential", "unclassified", "tertiary", "secondary", "primary", "motorway", "trunk")
        or t.get("area") == "yes"
        or t.get("indoor") == "yes"
    ):
        continue
    line = [pt(row[1:]) for row in coords]
    if hw in ("residential", "unclassified"):
        draw.line(line, "#e4e9e5")
    else:
        arteries.append((line, hw))
for line, hw in arteries:
    strong = hw in ("trunk", "motorway", "primary")
    if strong:
        draw.line(line, "#b0b9b6", 4)
    draw.line(line, "#fff4ce" if strong else "#faf9ef", 2 if strong else 1)
for w in (
    o.FileProcessor(pbf)
    .with_locations()
    .with_filter(o.filter.EntityFilter(o.osm.WAY))
    .with_filter(o.filter.TagFilter(("aeroway", "runway"), ("aeroway", "taxiway")))
):
    if len(w.nodes) > 1:
        draw.line(
            [pt((n.lon, n.lat)) for n in w.nodes], "#a1abae", 3 if w.tags["aeroway"] == "runway" else 1
        )
buf = io.BytesIO()
img.save(buf, format="WEBP", lossless=True, method=4)
raw = buf.getvalue()
name = "metro-" + hashlib.sha256(raw).hexdigest()[:16] + ".bin"
(base / name).write_bytes(raw)
manifest["backdrop"] = name
dest.write_bytes(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")).encode())
print("City map texture", name, len(raw))
