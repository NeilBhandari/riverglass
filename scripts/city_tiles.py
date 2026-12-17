"""Group four 600 m detail cells into one city file. Keep downtown as-is."""

import sys, json, gzip, hashlib, math, re
from pathlib import Path
from collections import defaultdict
import shapely as g
from shapely import box
from shapely.geometry import mapping, shape

out = Path(sys.argv[1])
root = Path(__file__).resolve().parents[1]
# A supplemental extent can rebuild the visual layer in a separate staging
# directory while preserving Chicago's original routing tables and place IDs.
stage = Path(sys.argv[2]) if len(sys.argv) > 2 else out
folder = stage / "tiles" if stage != out else root / "public/riverglass-city"
folder.mkdir(exist_ok=True)
read = lambda name: json.loads((out / name).read_bytes())


def packed(o):
    return json.dumps(o, ensure_ascii=False, separators=(",", ":"))


def save(name, obj):
    (stage / name).write_text(packed(obj), encoding="utf8")


def emit(name, obj):
    data = gzip.compress(packed(obj).encode(), compresslevel=6, mtime=0)
    filename = name + "-" + hashlib.sha256(data).hexdigest()[:16] + ".bin"
    (folder / filename).write_bytes(data)
    return [filename, len(data)]


legacy = json.loads((root / "src/data/chicago.json").read_bytes())
bounds = shape(json.loads((stage / "boundary.json").read_bytes()))
central = box(*legacy["bounds"])
base = box(*legacy["groundBounds"])
g.prepare(bounds)
g.prepare(base)
lon, lat = legacy["origin"]
sx, sy = 82994.65611147023, 111071.12769006629


def local(x, y):
    return (x - lon) * sx, (lat - y) * sy


def world(x, y):
    return lon + x / sx, lat - y / sy


def idx(x):
    return math.floor(x / 1200 + 0.5)


def tile(i, j):
    return tiles[f"{i}_{j}"]


def cell(x, y):
    return tile(idx(x), idx(y))


tiles = defaultdict(lambda: dict(b=[], roads=[], greens=[], water=[], bridges=[]))


def split(poly, kind):
    if poly.is_empty:
        return
    if not poly.is_valid:
        poly = g.make_valid(poly)
    if not poly.intersects(bounds) and kind != "lake":
        return
    if kind != "lake" and not bounds.contains(poly):
        poly = poly.intersection(bounds)
    if kind == "lake":
        kind = "water"
    if base.intersects(poly):
        poly = poly.difference(base)
    if poly.is_empty:
        return
    poly = poly.simplify(0.000009)
    w, s, e, n = poly.bounds
    x, z = local(w, n)
    u, v = local(e, s)
    for i in range(idx(x), idx(u) + 1):
        for j in range(idx(z), idx(v) + 1):
            for p in g.get_parts(
                poly.intersection(
                    box(*world(i * 1200 - 600, j * 1200 + 600), *world(i * 1200 + 600, j * 1200 - 600))
                )
            ):
                if p.geom_type == "Polygon" and p.area > 1e-10:
                    tile(i, j)[kind].append(mapping(p)["coordinates"])


def number(s):
    m = re.fullmatch(r"(\d+(?:\.\d+)?)\s*m?", s or "")
    return float(m[1]) if m else 0


if (out / "lake.json").exists():
    for part in read("lake.json"):
        split(g.Polygon(part[0], part[1:]), "lake")
places = read("nodes.json")
visited = set()
count = 0
small = {}
for line in (out / "features.jsonl").open(encoding="utf8"):
    ref, t, rings = json.loads(line)
    pts = rings[0][:-1]
    if len(pts) < 3:
        continue
    id = "way/" + str(ref) if ref > 0 else "relation/" + str(-ref)
    name = t.get("name", "")
    kind = t.get("building") or ("grandstand" if t.get("leisure") == "bleachers" else None)
    x = sum(p[0] for p in pts) / len(pts)
    y = sum(p[1] for p in pts) / len(pts)
    inside = g.contains_xy(bounds, x, y)
    if name and inside and not g.contains_xy(central, x, y) and id not in visited:
        a = t.get("amenity")
        tu = t.get("tourism")
        place = None
        if tu in ("hotel", "museum", "gallery"):
            place = tu
        elif a in ("restaurant", "cafe", "arts_centre", "theatre"):
            place = a
        elif t.get("leisure") == "park":
            place = "park"
        elif (
            tu in ("attraction", "zoo", "aquarium", "viewpoint")
            or t.get("natural") == "beach"
            or t.get("leisure") in ("stadium", "nature_reserve")
            or a == "university"
            or name == "Garfield Park Conservatory"
        ):
            place = "landmark"
        if place:
            u = t.get("website", "")
            places.append([id, name, place, [x, y], u if u.startswith("https://") else "", pts])
            visited.add(id)
    if (
        kind
        and kind not in ("no", "roof", "construction", "train_station")
        and t.get("location") != "underground"
        and inside
    ):
        a, b = local(x, y)
        i, j = idx(a), idx(b)

        # Decimetre precision. Ring coordinates are relative to the cell.
        def encode(ring):
            buf = []
            for u, v in ring[:-1]:
                dx = round((u - lon) * sx * 10) - i * 12000
                dz = round((lat - v) * sy * 10) - j * 12000
                if not buf or buf[-2] != dx or buf[-1] != dz:
                    buf.extend([dx, dz])
            return buf

        outer = encode(rings[0])
        if len(outer) < 6:
            continue
        area = (
            abs(
                sum(
                    outer[k - 2] * outer[k + 1] - outer[k - 1] * outer[k]
                    for k in range(0, len(outer), 2)
                )
            )
            / 200
        )
        if area < 13.8:
            continue
        h = number(t.get("height")) or number(t.get("building:levels")) * 3
        if not h:
            h = (
                4
                if kind in ("garage", "garages", "shed")
                else 7 if kind in ("house", "residential", "detached") else 12
            )
        address = " ".join(filter(None, [t.get("addr:housenumber"), t.get("addr:street")]))
        tile(i, j)["b"].append(
            [
                ref,
                round(min(h, 455), 1),
                kind,
                name,
                address,
                outer,
                *[encode(p) for p in rings[1:] if len(p) >= 4],
            ]
        )
        count += 1
        key = (math.floor(a / 125), math.floor(b / 125))
        if h * math.sqrt(area) > small.get(key, [0])[0]:
            small[key] = [
                h * math.sqrt(area),
                round(a),
                round(b),
                round(h),
                max(3, min(110, round(math.sqrt(area)))),
            ]
        if count % 100000 == 0:
            print("Building meshes", count, flush=True)
    if t.get("natural") == "water":
        split(g.Polygon(pts, rings[1:]), "water")
    elif (
        t.get("leisure") in ("park", "garden", "golf_course", "pitch", "stadium")
        or t.get("landuse") in ("grass", "recreation_ground", "forest", "flowerbed")
        or t.get("natural") in ("wood", "grassland", "scrub")
    ):
        split(g.Polygon(pts, rings[1:]), "greens")
    elif t.get("man_made") == "bridge":
        split(g.Polygon(pts, rings[1:]), "bridges")
save("places.json", places)
print("Buildings", count, "places", len(places), flush=True)
for line in (out / "highways.jsonl").open(encoding="utf8"):
    ref, t, nodes = json.loads(line)
    hw = t["highway"]
    if (
        hw in ("elevator", "proposed", "construction", "platform", "corridor")
        or t.get("indoor") == "yes"
        or t.get("tunnel")
        or t.get("layer", "0").startswith("-")
        or t.get("location") == "underground"
    ):
        continue
    path = g.LineString([p[1:] for p in nodes])
    if base.contains(path) or not bounds.intersects(path):
        continue
    if base.intersects(path):
        path = path.difference(base)
    if not bounds.contains(path):
        path = path.intersection(bounds)
    for l in g.get_parts(path.simplify(0.000009)):
        if l.geom_type != "LineString":
            continue
        last = None
        points = list(l.coords)
        for a, b in zip(points, points[1:]):
            x, y = local((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            key = idx(x), idx(y)
            if last != key:
                last = key
                run = [a]
                tile(*key)["roads"].append(
                    [hw, number(t.get("width")) or None, t.get("bridge", "no") != "no", run]
                )
            run.append(b)
manifest = dict(
    **read("source.json"),
    bounds=bounds.bounds,
    buildings=count,
    sections={},
    districts=emit("sky", [p[1:] for p in small.values()]),
)
for k, chunk in sorted(tiles.items()):
    manifest["sections"][k] = emit("map-" + k, dict(key=k, **chunk))
save("map.json", manifest)
sizes = [v[1] for v in manifest["sections"].values()]
print(
    "City sections",
    len(tiles),
    "max",
    max(sizes),
    "sum",
    sum(sizes),
    "mean",
    sum(sizes) / len(sizes),
    flush=True,
)
