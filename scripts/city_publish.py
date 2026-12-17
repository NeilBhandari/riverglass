"""Join city destinations to real network endpoints and emit static assets."""

from pathlib import Path
import hashlib, json, gzip, sys, io, csv, zipfile, re
import numpy as np
from scipy.spatial import cKDTree
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components
from timetable import timetable, metric

out, gtfs = map(Path, sys.argv[1:3])
root = Path(__file__).resolve().parents[1]
data = root / "src/data"
folder = root / "public/riverglass-city"


def read(p):
    return json.loads(p.read_bytes())


def pack(o):
    return json.dumps(o, ensure_ascii=False, separators=(",", ":")).encode()


def emit(name, raw):
    b = gzip.compress(raw, compresslevel=7, mtime=0)
    filename = name + "-" + hashlib.sha256(b).hexdigest()[:16] + ".bin"
    (folder / filename).write_bytes(b)
    print(filename, len(b), flush=True)
    return filename


manifest = read(out / "map.json")
streets = read(data / "streets.json")
assert manifest["base"] == streets["sha256"]
legacy = np.reshape(streets["points"], (-1, 2))[list(streets["anchors"].values())]
points = legacy / 1e7
places = read(out / "places.json")
# Station locations mark the airport transit entrances. Airfield labels are
# often at the runway or on an approach road and are unsuitable for routing.
z = zipfile.ZipFile(gtfs)
for r in csv.DictReader(io.TextIOWrapper(z.open("stops.txt"), encoding="utf-8-sig")):
    if r["stop_id"] in ("40890", "40930"):
        name = (
            "O’Hare International Airport" if r["stop_id"] == "40890" else "Midway International Airport"
        )
        places.append(
            [
                "station/" + r["stop_id"],
                name,
                "landmark",
                [float(r["stop_lon"]), float(r["stop_lat"])],
                "",
                None,
            ]
        )
destinations = {125667497: "Frederick C. Robie House", 210701534: "Pullman Administration Building"}
for raw in (out / "features.jsonl").open(encoding="utf8"):
    if not raw.startswith(("[125667497,", "[210701534,")):
        continue
    ref, t, rings = json.loads(raw)
    places.append(
        [
            "way/" + str(ref),
            destinations[ref],
            "landmark",
            np.mean(rings[0], axis=0).tolist(),
            "",
            rings[0],
        ]
    )
foot = np.load(out / "foot.npz")
xy = foot["pts"]
edges = foot["e"]
signals = foot["signals"]
tree = cKDTree(metric(xy / 1e7))
_, labels = connected_components(
    csr_matrix((np.ones(len(edges), dtype="b"), (edges[:, 0], edges[:, 1])), shape=(len(xy), len(xy))),
    directed=True,
    connection="strong",
)
ids = np.flatnonzero(labels == np.bincount(labels).argmax())
main = cKDTree(metric(xy[ids] / 1e7))
catalog = {}
extra, guide = read(out / "guide.json")
base_places = read(data / "chicago.json")["places"]
original = {p[0] for p in places} | {p["id"] for p in base_places}
places.extend(extra)
seen = {}


def name_key(label):
    return re.sub(r"[^a-z0-9]", "", label.lower())


for place in base_places:
    seen.setdefault(name_key(place["name"]), []).append(metric(place["point"]))
# Community labels represent areas. Use a mapped street point nearby when
# the label falls inside a block. Individual venues keep the 65 m limit.
areas_path = out / "communities.json"
areas = read(areas_path)
dest = {}
for id, name, kind, pt, site, ring in places:
    if (
        id in streets["anchors"]
        or id in catalog
        or name.startswith("Chicago Midway International Airport")
        or name.startswith("Chicago O'Hare International Airport")
    ):
        continue
    if id == "node/6421453599":
        name = "Wrigley Field · Marquee"
    if id == "node/8416648250":
        name = "O’Hare neighborhood"
    near, i = main.query(metric(pt))
    i = ids[i]
    if near > 65 and ring:
        d, j = main.query(metric(ring))
        k = np.argmin(d * 4 + np.linalg.norm(metric(ring) - metric(pt), axis=1))
        if d[k] < 35:
            near, i, pt = d[k], ids[j[k]], ring[k]
    if (
        id.startswith("node/")
        and kind == "landmark"
        and name in areas
        and 65 < near <= 150
        and np.linalg.norm(metric(areas[name]) - metric(pt)) < 1
    ):
        pt = (xy[i] / 1e7).tolist()
        near = 0
    previous = seen.setdefault(name_key(name), [])
    point = metric(pt)
    if id not in original:
        # Only new records on the main connected pedestrian component.
        # Skip co-located duplicates and avoid filling the index with chains.
        if near > 65 or any(np.linalg.norm(point - other) < 90 for other in previous):
            continue
        if kind in ("fast_food", "bakery", "coffee", "ice_cream") and len(previous) >= 4:
            continue
        if kind in ("motel", "hostel", "guest_house"):
            kind = "hotel"
    previous.append(point)
    if near > 65:
        near, i = tree.query(metric(pt))
    catalog[id] = [id, name, kind, round(pt[0], 6), round(pt[1], 6)]
    dest[id] = int(i) if near <= 65 else -1
places = list(catalog.values())
old = tree.query(metric(points))[1]
assert np.max(tree.query(metric(points))[0]) < 1
anchors = np.r_[old, np.asarray(list(dest.values()))].astype("i")
all_pts = np.vstack([points, [row[3:5] for row in places]])
print(
    "City destinations",
    len(catalog),
    "walkable",
    len([i for i in dest.values() if i >= 0]),
    "core",
    len(old),
    flush=True,
)


def binary(network, anchors, road):
    p = network["pts"]
    edges = network["e"]
    n = len(p)
    m = len(edges)
    # One byte per vertex stores its outdegree and signal flag.
    degree = np.bincount(edges[:, 0], minlength=n)
    assert degree.max() < 128
    degree[network["signals"]] += 128
    rules = network["rules"]
    header = np.array([n, m, len(anchors[0]), len(rules)], dtype="<i4")
    delta = lambda a: np.diff(a, axis=0, prepend=np.zeros_like(a[:1])).astype("<i4")
    targets = (edges[:, 1] - edges[:, 0]).astype("<i4")
    values = [header, delta(p), targets, *anchors]
    if road:
        values.extend([delta(edges[:, 5]), rules])
    values.extend([degree.astype("B"), edges[:, 2].astype("B")])
    if road:
        values.extend([edges[:, 3].astype("B"), edges[:, 4].astype("B")])
    return b"".join(v.tobytes() for v in values)


manifest["walk"] = emit("foot", binary(foot, [anchors], False))
motor = np.load(out / "motor.npz")
drive = []
for mode, limit in [("car", 210), ("bike", 145)]:
    ids = motor[mode]
    d, i = cKDTree(metric(motor["pts"][ids] / 1e7)).query(metric(all_pts))
    drive.append(np.where(d <= limit, ids[i], -1).astype("<i4"))
    print(mode, "matched", np.sum(d <= limit), flush=True)
manifest["road"] = emit("motor", binary(motor, drive, True))
rail = timetable(
    gtfs, [-88.006, 41.643, -87.398, 42.093], xy / 1e7, edges, signals, np.maximum(anchors, 0)
)
for access in rail["access"]:
    for i in np.flatnonzero(anchors < 0):
        access[i] = []
manifest["rail"] = emit("cta", pack(rail))
# Small, overlapping walking graphs for station connections and short trips.
# A 2.4 km cell has a 1.5 km apron. The worker certifies the optimum before
# accepting a local result. All endpoints use the original global node IDs.
extra = np.r_[anchors, np.asarray(rail["nodes"], dtype="i")].astype("i")
coords = (xy / 1e7 - [-87.62595, 41.88895]) * [83000, 111100]
ids = np.unique(extra[extra >= 0])
files = {}
cells = np.floor(coords / 2400 + 0.5).astype("i")
mapping = np.empty(len(xy), dtype="i")
for i, j in sorted(set(map(tuple, cells[ids].tolist()))):
    mask = (np.abs(coords[:, 0] - i * 2400) <= 2700) & (np.abs(coords[:, 1] - j * 2400) <= 2700)
    mapping.fill(-1)
    mapping[mask] = np.arange(mask.sum())
    local = edges[mask[edges[:, 0]] & mask[edges[:, 1]]].copy()
    local[:, :2] = mapping[local[:, :2]]
    points = xy[mask]
    lights = mapping[signals[mask[signals]]]
    match = mapping[extra]
    match[extra < 0] = -1
    raw = binary(dict(pts=points, e=local, signals=lights, rules=np.empty(0, dtype="i")), [match], False)
    files[str(i) + "_" + str(j)] = emit("near-" + str(i) + "_" + str(j), raw)
manifest["near"] = files
manifest["access"] = emit(
    "access",
    pack(
        dict(
            anchors=anchors.tolist(),
            stations=rail["nodes"],
            points=np.rint(coords[np.maximum(extra, 0)]).astype("i").tolist(),
        )
    ),
)

manifest["stations"] = len(rail["stations"])
manifest["places"] = places
# The directory carries only names and map pins. Open this resource on demand.
indexed = dict.fromkeys([p["id"] for p in base_places] + list(catalog))
details = {id: guide[id] for id in indexed if id in guide and guide[id][0]}
manifest["guide"] = emit("guide", pack(details))
manifest["guideStart"] = next(i for i,p in enumerate(places) if p[0] not in original)
print("New walkable places", len(places)-manifest["guideStart"], "details",len(details))
if (data / "citywide.json").exists():
    previous_manifest = read(data / "citywide.json")
    if previous_manifest["pbf"] == manifest["pbf"]:
        manifest["backdrop"] = previous_manifest["backdrop"]
manifest["main"] = len(old)
manifest["walkNodes"] = len(xy)
manifest["roadNodes"] = len(motor["pts"])
manifest["anchorHash"] = hashlib.sha256("\n".join(streets["anchors"]).encode()).hexdigest()
manifest["feed"] = rail["feed"]
(data / "citywide.json").write_bytes(pack(manifest))
print("Published local city files", flush=True)
