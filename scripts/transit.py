"""Build lazy CTA bus schedules and rail entrance records. Python 3.12 + osmium."""

import csv
import gzip
import hashlib
import io
import json
import math
import sys
from array import array
from bisect import bisect_left
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from zipfile import ZipFile

import osmium


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def pack(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()


city = Path("public/riverglass-city")
manifest = json.loads(Path("src/data/citywide.json").read_bytes())


def asset(prefix, data):
    content = gzip.compress(pack(data), 9, mtime=0)
    name = prefix + "-" + hashlib.sha256(content).hexdigest()[:16] + ".bin"
    (city / name).write_bytes(content)
    return name


def xy(row):
    return float(row["stop_lon"]), float(row["stop_lat"])


def distance(a, b):
    return math.hypot((a[0] - b[0]) * 83000, (a[1] - b[1]) * 111100)


def access(stops, pbf):
    # Keep station-level flags separate from entrance-level evidence. Some CTA
    # stairs have boarding=1. Do not promote these or conflicting nearby tags.
    rail = json.loads(gzip.decompress((city / manifest["rail"]).read_bytes()))
    station_ids = {xy(r): i for i, r in stops.items() if r["location_type"] == "1"}
    keys = [station_ids[(x, y)] for _, x, y in rail["stations"]]
    stations = {k: xy(stops[k]) for k in keys}
    entries = {k: [] if stops[k]["wheelchair_boarding"] == "1" else None for k in keys}
    blocked = []
    for code, r in stops.items():
        if r["location_type"] != "2":
            continue
        parent = r["parent_station"]
        if (r["wheelchair_boarding"] != "1" or "stair" in r["stop_desc"].lower()
                or entries.get(parent) is None):
            blocked.append(xy(r))
        else:
            entries[parent].append([*xy(r), r["stop_name"], int(code)])

    class Entrances(osmium.SimpleHandler):
        def node(self, node):
            if (node.tags.get("railway") != "subway_entrance" or node.tags.get("wheelchair") != "yes"
                    or node.tags.get("entrance") == "exit" or node.tags.get("access") in ("no", "private")):
                return
            p = (node.location.lon, node.location.lat)
            (d, k), (other, _) = sorted((distance(p, v), k) for k, v in stations.items())[:2]
            if d > 100 or other - d < 40 or entries[k] is None:
                return
            if any(distance(p, x) < 15 for x in blocked + entries[k]):
                return
            entries[k].append([*p, "", node.id])

    Entrances().apply_file(str(pbf))
    rows = [entries[k] for k in keys]
    print(len(rows), "stations,", sum(bool(r) for r in rows), "with entrance candidates,",
          sum(len(r or []) for r in rows), "entrances")
    return asset("entrances", rows)


def build(gtfs, pbf):
    assert digest(gtfs) == manifest["feed"] and digest(pbf) == manifest["pbf"]
    z = ZipFile(gtfs)

    def read(name):
        return io.TextIOWrapper(z.open(name + ".txt"), encoding="utf-8-sig", newline="")

    def rows(name):
        return csv.DictReader(read(name))

    stops = {r["stop_id"]: r for r in rows("stops")}
    entrances = access(stops, pbf)
    routes = {r["route_id"]: r for r in rows("routes") if r["route_type"] == "3"}
    lines = {k: i for i, k in enumerate(routes)}
    trips = {r["trip_id"]: r for r in rows("trips") if r["route_id"] in routes}
    services = {r["service_id"] for r in trips.values()}
    dates = defaultdict(set)
    for r in rows("calendar"):
        if r["service_id"] not in services:
            continue
        day = date.fromisoformat(r["start_date"])
        while day <= date.fromisoformat(r["end_date"]):
            if r[list(r)[day.weekday() + 1]] == "1":
                dates[day.isoformat()].add(r["service_id"])
            day += timedelta(days=1)
    for r in rows("calendar_dates"):
        if r["service_id"] in services:
            ids = dates[date.fromisoformat(r["date"]).isoformat()]
            (ids.add if r["exception_type"] == "1" else ids.discard)(r["service_id"])

    shapes = defaultdict(list)
    needed = {r["shape_id"] for r in trips.values()}
    for r in rows("shapes"):
        if r["shape_id"] in needed:
            shapes[r["shape_id"]].append((int(r["shape_pt_sequence"]), float(r["shape_dist_traveled"]),
                                           round(float(r["shape_pt_lon"]) * 1e6),
                                           round(float(r["shape_pt_lat"]) * 1e6)))
    for shape in shapes.values():
        shape.sort()

    seconds = {}
    times = defaultdict(lambda: array("i"))
    stop_ids = {}
    belongs = defaultdict(set)
    reader = csv.reader(read("stop_times"))
    assert next(reader) == "trip_id arrival_time departure_time stop_id stop_sequence stop_headsign pickup_type shape_dist_traveled".split()
    for trip, arrival, depart, code, seq, _, pickup, pos in reader:
        if trip not in trips:
            continue
        assert arrival == depart and pickup in ("", "0", "1")
        if depart not in seconds:
            h, m, s = map(int, depart.split(":"))
            seconds[depart] = h * 3600 + m * 60 + s
        idx = stop_ids.setdefault(code, len(stop_ids))
        belongs[code].add(lines[trips[trip]["route_id"]])
        times[trip].extend((int(seq), ~idx if pickup == "1" else idx, seconds[depart], int(pos)))
    assert len(times) == len(trips)
    print(len(trips), "trips,", len(stop_ids), "bus stops")
    groups = defaultdict(lambda: defaultdict(lambda: defaultdict(list)))
    for trip, values in times.items():
        r = trips[trip]
        _, ids, departures, distances = zip(*sorted(zip(*[iter(values)] * 4)))
        assert list(departures) == sorted(departures)
        key = (r["direction"], r["shape_id"], ids, distances)
        offsets = tuple(s - departures[0] for s in departures)
        groups[r["route_id"]][key][r["service_id"], offsets].append(departures[0])

    files = []
    for route, r in routes.items():
        patterns = []
        paths = {}
        for (direction, shape, ids, ds), variants in groups[route].items():
            path = shapes[shape]
            pts = tuple(c for _, _, x, y in path for c in (x, y))
            idx = paths.setdefault(pts, len(paths))
            pos = [d for _, d, _, _ in path]
            assert pos == sorted(pos)
            vertices = [bisect_left(pos, d) for d in ds]
            runs = [[service, offsets, sorted(first)] for (service, offsets), first in variants.items()]
            patterns.append([direction, idx, ids, vertices, runs])
        assert patterns
        name = asset("bus-" + str(lines[route]), {"paths": list(paths), "patterns": patterns})
        files.append([r["route_short_name"], r["route_long_name"], name])

    index = asset("buses", {
        "lines": files,
        "dates": {k: sorted(v) for k, v in sorted(dates.items())},
        "stops": [[int(k), stops[k]["stop_name"], *xy(stops[k]), sorted(belongs[k])] for k in stop_ids],
    })
    Path("src/data/transit.json").write_bytes(pack({
        "feed": manifest["feed"], "pbf": manifest["pbf"], "rail": manifest["rail"],
        "bus": index, "entries": entrances, "routes": [r[2] for r in files],
    }))
    print(index, len(files), "routes")


if __name__ == "__main__":
    build(*map(Path, sys.argv[1:]))
