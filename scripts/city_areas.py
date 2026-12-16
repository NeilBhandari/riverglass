"""Check every City of Chicago community area and build the jump menu."""

import json, gzip, shapely as g
import sys
import numpy as np
from pathlib import Path
from shapely.geometry import shape

root = Path(__file__).resolve().parents[1]
out, areas_file = map(Path, sys.argv[1:3])
data = root / "src/data"
areas = json.loads(areas_file.read_bytes())["features"]
city = json.loads((out / "map.json").read_bytes())
places = json.loads((out / "nodes.json").read_bytes())
center = json.loads((data / "chicago.json").read_bytes())
buildings = json.loads((data / "neighborhoods.json").read_bytes())
land = json.load(open(out / "boundary.json"))
limits = shape(land)


def coords(x, z):
    return -87.62595 + x / 82994.65611147, 41.88895 - z / 111071.12769


pts = [b["center"] for b in center["buildings"]] + [
    b[4:6] for t in buildings["tiles"].values() for b in t["boxes"]
]
for key, (file, n) in city["sections"].items():
    i, j = map(int, key.split("_"))
    t = json.loads(gzip.decompress((root / "public/riverglass-city" / file).read_bytes()))
    for row in t["b"]:
        p = row[5]
        pts.append(
            coords(i * 1200 + sum(p[0::2]) / (5 * len(p)), j * 1200 + sum(p[1::2]) / (5 * len(p)))
        )
trees = [
    g.STRtree(g.points(np.array(ps)))
    for ps in (pts, np.load(out / "foot.npz")["pts"] / 1e7, np.load(out / "motor.npz")["pts"] / 1e7)
]
counts = {}
labels = {}
for f in areas:
    name = (
        f["properties"]["community"]
        .title()
        .replace("O'Hare", "O’Hare")
        .replace("Mckinley", "McKinley")
        .replace("Ohare", "O’Hare")
    )
    poly = shape(f["geometry"])
    x, y = poly.representative_point().coords[0]
    k = next(
        (
            p[3]
            for p in places
            if p[1] == name and p[0].startswith("node/") and poly.contains(g.Point(*p[3]))
        ),
        [x, y],
    )
    labels[name] = [round(c, 6) for c in k]
    counts[name] = [len(tree.query(poly, predicate="contains")) for tree in trees]
print(
    [sum(r[i] > 0 for r in counts.values()) for i in range(3)],
    "min",
    np.min(list(counts.values()), axis=0),
    "max",
    np.max(list(counts.values()), axis=0),
)
print("made", len(pts), "in city", sum(r[0] for r in counts.values()))
assert len(labels) == 77 and all(min(row) > 0 for row in counts.values())
assert all(limits.contains(g.Point(*p)) for p in labels.values())
(out / "communities.json").write_text(json.dumps(labels, ensure_ascii=False), encoding="utf8")
(data / "areas.json").write_text(
    json.dumps(dict(sorted(labels.items())), ensure_ascii=False, indent=1), encoding="utf8"
)
(out / "audit.json").write_text(json.dumps(counts, ensure_ascii=False), encoding="utf8")
