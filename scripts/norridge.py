"""Extend only the visual tiles and directory using the existing regional routing apron.
Run after the Chicago map, venue and timetable builds. Inputs: metro directory, pinned PBF.
"""

from pathlib import Path
import shapely as g
import json
import osmium as o
from shapely.ops import polygonize, unary_union
import sys
import gzip
import hashlib
import subprocess
import numpy as np


def norridge(pbf):
    parts = {}
    for rel in o.FileProcessor(pbf, o.osm.RELATION).with_filter(
        o.filter.IdFilter([123427])
    ):
        assert rel.tags.get("name") == "Norridge"
        parts = {m.ref: m.role for m in rel.members if m.type == "w"}
    lines = {"outer": [], "inner": []}
    for way in (
        o.FileProcessor(pbf)
        .with_locations()
        .with_filter(o.filter.EntityFilter(o.osm.WAY))
        .with_filter(o.filter.IdFilter(list(parts)))
    ):
        lines[parts[way.id] or "outer"].append([(n.lon, n.lat) for n in way.nodes])
    return unary_union(list(polygonize(lines["outer"]))).difference(
        unary_union(list(polygonize(lines["inner"])))
    )


def scan(pbf, region):
    g.prepare(region)
    w, s, e, n = region.bounds
    for item in (
        o.FileProcessor(pbf)
        .with_locations()
        .with_filter(o.filter.EntityFilter(o.osm.NODE | o.osm.WAY))
        .with_filter(o.filter.KeyFilter("name"))
    ):
        if item.is_node():
            x, y = item.lon, item.lat
            key = "node/" + str(item.id)
        else:
            if (
                not item.is_closed()
                or len(item.nodes) < 4
                or not item.nodes[0].location.valid()
            ):
                continue
            if (
                not w - 0.01 < item.nodes[0].lon < e + 0.01
                or not s - 0.01 < item.nodes[0].lat < n + 0.01
            ):
                continue
            ring = [(p.lon, p.lat) for p in item.nodes if p.location.valid()]
            if len(ring) < 4:
                continue
            point = g.Polygon(ring).representative_point()
            x, y = point.x, point.y
            key = "way/" + str(item.id)
        if w <= x <= e and s <= y <= n and g.contains_xy(region, x, y):
            yield key, dict(item.tags), x, y


def pack(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()


def read(path):
    return json.loads(path.read_bytes())


def directory(pbf, village, out, guide):
    # Keep the actual venue pin. Large shopping centers can have a long walk
    # through a parking lot to the nearest mapped public pedestrian path.
    pts = np.load(out / "foot.npz")["pts"] / 1e7
    town = pts[
        (pts[:, 0] > -87.86)
        & (pts[:, 0] < -87.79)
        & (pts[:, 1] > 41.94)
        & (pts[:, 1] < 41.99)
    ]
    venues = []
    for key, t, x, y in scan(pbf, village):
        if t.get("access") in ("private", "no") or any(
            t.get(k) == "yes" for k in ("abandoned", "vacant", "disused")
        ):
            continue
        kind = t.get("amenity")
        if t.get("place") == "town":
            kind = "area"
        elif t.get("tourism") in ("motel", "hotel"):
            kind = "hotel"
        elif t.get("shop") in ("bakery", "ice_cream"):
            kind = t["shop"]
        elif t.get("shop") == "mall" and t.get("building"):
            # The surrounding retail parcel is also named for the same mall.
            kind = "mall"
        elif t.get("leisure") == "park":
            kind = "park"
        elif kind not in (
            "restaurant",
            "cafe",
            "bar",
            "fast_food",
            "ice_cream",
            "cinema",
            "pub",
            "theatre",
        ):
            continue
        assert key not in guide
        label = t["name"]
        address = " ".join(
            filter(None, [t.get("addr:housenumber"), t.get("addr:street")])
        )
        tags = []
        for tag, title in [
            ("wheelchair", "Wheelchair access"),
            ("outdoor_seating", "Outdoor seating"),
            ("indoor_seating", "Indoor seating"),
        ]:
            if t.get(tag) == "yes":
                tags.append(title)
        if t.get("wheelchair") == "no":
            tags.append("No wheelchair access")
        if t.get("wheelchair") == "limited":
            tags.append("Limited wheelchair access")
        if key == "way/822781715":
            tags.append("Playground")
        if kind == "mall":
            address = "North Harlem Avenue"
        cuisine = t.get("cuisine", "").replace("_", " ").replace(";", ", ")
        guide[key] = [
            "Norridge",
            kind,
            cuisine,
            address,
            t.get("opening_hours", ""),
            "|".join(tags),
        ]
        row = [key, label, kind, round(x, 7), round(y, 7)]
        d = np.hypot((town[:, 0] - x) * 83000, (town[:, 1] - y) * 111100)
        if d.min() > 75:
            if d.min() > 150:
                raise ValueError("Check street approach for " + label)
            row.append(town[d.argmin()].tolist())
        venues.append(row)
    return venues


def build(out, pbf):
    root = Path(__file__).resolve().parents[1]
    path = root / "src/data/citywide.json"
    assets = root / "public/riverglass-city"
    city = read(path)
    with pbf.open("rb") as f:
        assert (
            hashlib.file_digest(f, "sha256").hexdigest()
            == city["pbf"]
            == read(out / "source.json")["pbf"]
        )
    village = norridge(pbf)
    original = g.geometry.shape(read(out / "boundary.json"))
    assert village.is_valid and 0.0005 < village.area < 0.00051
    assert original.buffer(0.015).covers(village) and not original.overlaps(village)
    stage = out / "norridge"
    stage.mkdir(exist_ok=True)
    boundary = stage / "boundary.json"
    combined = original.union(village)
    assert combined.geom_type == "Polygon" and combined.is_valid
    if "--reuse-tiles" in sys.argv:
        assert combined.equals(g.geometry.shape(read(boundary)))
    else:
        boundary.write_bytes(pack(g.geometry.mapping(combined)))
        subprocess.run(
            [sys.executable, root / "scripts/city_tiles.py", out, stage], check=True
        )
    scene = read(stage / "map.json")
    assert scene["pbf"] == city["pbf"] and scene["base"] == city["base"]
    assert scene["buildings"] > read(out / "map.json")["buildings"]
    old = {
        city["guide"],
        city["districts"][0],
        city["backdrop"],
        *[v[0] for v in city["sections"].values()],
    }
    guide = json.loads(gzip.decompress((assets / city["guide"]).read_bytes()))
    for row in city.get("nearby", []):
        del guide[row[0]]
    city["nearby"] = directory(pbf, village, out, guide)
    existing = {row[0] for row in city["places"]}
    assert all(row[0] not in existing for row in city["nearby"])
    raw = gzip.compress(pack(guide), 7, mtime=0)
    city["guide"] = "guide-" + hashlib.sha256(raw).hexdigest()[:16] + ".bin"
    (assets / city["guide"]).write_bytes(raw)
    for k in ("districts", "buildings", "sections"):
        city[k] = scene[k]
    for name, size in [scene["districts"], *scene["sections"].values()]:
        if not (assets / name).is_file():
            data = (stage / "tiles" / name).read_bytes()
            assert len(data) == size and name.endswith(
                hashlib.sha256(data).hexdigest()[:16] + ".bin"
            )
            (assets / name).write_bytes(data)
    path.write_bytes(pack(city))
    subprocess.run(
        [sys.executable, root / "scripts/city_background.py", out, pbf, boundary],
        check=True,
    )
    current = read(path)
    obsolete = old - {
        current["guide"],
        current["districts"][0],
        current["backdrop"],
        *[v[0] for v in current["sections"].values()],
    }
    print(len(city["nearby"]), "pins,", len(obsolete), "retired assets")
    for name in sorted(obsolete):
        print("Superseded", name)


if __name__ == "__main__":
    build(Path(sys.argv[1]), Path(sys.argv[2]))
