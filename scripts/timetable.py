"""Build bounded road and train data. Python 3.12 + SciPy. See README for input sources."""

import csv
import hashlib
import io
import math
from collections import defaultdict
from datetime import date, timedelta
from zipfile import ZipFile
from bisect import bisect_left
import numpy as np
from scipy.spatial import cKDTree
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra


def metric(coords):
    return np.array(coords) * [83000, 111100]


def service_data(gtfs, bounds):
    west, south, east, north = bounds
    z = ZipFile(gtfs)

    def read(name):
        return csv.DictReader(io.TextIOWrapper(z.open(name + ".txt"), encoding="utf-8-sig"))

    def point(r, prefix="stop"):
        return float(r[prefix + "_lon"]), float(r[prefix + "_lat"])

    def inside(xy):
        x, y = xy
        return west <= x <= east and south <= y <= north

    stops = {r["stop_id"]: r for r in read("stops")}
    routes = {
        r["route_id"]: r["route_long_name"].removesuffix(" Line")
        for r in read("routes")
        if r["route_type"] == "1"
    }
    trips = {r["trip_id"]: r for r in read("trips") if r["route_id"] in routes}
    services = {r["service_id"] for r in trips.values()}
    shapes = defaultdict(list)
    shape_ids = {r["shape_id"] for r in trips.values()}
    for r in read("shapes"):
        if r["shape_id"] in shape_ids:
            shapes[r["shape_id"]].append((float(r["shape_dist_traveled"]), point(r, "shape_pt")))
    for pts in shapes.values():
        pts.sort()
    times = defaultdict(list)

    def sec(hms):
        h, m, s = map(int, hms.split(":"))
        return (h * 60 + m) * 60 + s

    for r in read("stop_times"):
        if r["trip_id"] in trips:
            st = stops[r["stop_id"]]["parent_station"]
            times[r["trip_id"]].append(
                (
                    int(r["stop_sequence"]),
                    st,
                    sec(r["departure_time"]),
                    float(r["shape_dist_traveled"]),
                    r["pickup_type"],
                )
            )
    stations = {}
    legs = {}
    patterns = defaultdict(list)

    def station(id):
        return stations.setdefault(id, len(stations))

    for id, rows in times.items():
        t = trips[id]
        row = sorted(rows)
        run = []
        previous = None

        def flush():
            if not run:
                return
            first = run[0][1]
            key = (t["service_id"], tuple((i, a - first, b - first) for i, a, b in run))
            patterns[key].append(first)
            run.clear()

        # Only consecutive in-bounds stops with a contiguous GTFS shape.
        for a, b in zip(row, row[1:]):
            if (
                a[4] == "1"
                or a[2] >= b[2]
                or not all(st and inside(point(stops[st])) for st in (a[1], b[1]))
            ):
                continue
            shape = shapes[t["shape_id"]]
            lo = bisect_left(shape, (a[3],))
            hi = bisect_left(shape, (b[3],))
            trace = [p for d, p in shape[lo:hi]]
            if not trace or any(not inside(p) for p in trace):
                continue
            u, v = station(a[1]), station(b[1])
            if u == v:
                continue
            key = (t["shape_id"], u, v, a[3], b[3])
            if key not in legs:
                pts = [point(stops[a[1]])] + trace + [point(stops[b[1]])]
                legs[key] = (
                    len(legs),
                    [u, v, routes[t["route_id"]], [round(c * 1e7) for p in pts for c in p]],
                )
            if previous != a:
                flush()
            run.append((legs[key][0], a[2], b[2]))
            previous = b
        flush()
    dates = defaultdict(set)
    parse = lambda ds: date.fromisoformat(ds)
    for r in read("calendar"):
        if r["service_id"] not in services:
            continue
        d = parse(r["start_date"])
        while d <= parse(r["end_date"]):
            if r[list(r)[1 + d.weekday()]] == "1":
                dates[d].add(r["service_id"])
            d += timedelta(days=1)
    for r in read("calendar_dates"):
        if r["service_id"] in services:
            s = dates[parse(r["date"])]
            (s.add if r["exception_type"] == "1" else s.discard)(r["service_id"])
    names = [[stops[k]["stop_name"], *point(stops[k])] for k in stations]
    print("train", len(names), len(legs), len(patterns), min(dates), max(dates), routes, flush=True)
    return dict(
        stations=names,
        shapes=[v[1] for v in legs.values()],
        departures=[[s, path, sorted(set(deps))] for (s, path), deps in patterns.items()],
        dates={str(k): sorted(v) for k, v in sorted(dates.items())},
        feed=hashlib.sha256(gtfs.read_bytes()).hexdigest(),
    )


def timetable(gtfs, bounds, foot, edges, signals, anchors):
    service = service_data(gtfs, bounds)
    names = service["stations"]
    # Getting to and from a platform uses the directed walking graph.
    a, b, penalty = edges.T
    length = np.linalg.norm(metric(foot[a]) - metric(foot[b]), axis=1)
    lights = np.zeros(len(foot))
    lights[signals] = 9
    seconds = length / np.where(penalty == 165, 0.8, 1.32) + lights[b]
    graph = csr_matrix((seconds, (a, b)), shape=(len(foot), len(foot)))
    gaps, nearest = cKDTree(metric(foot)).query(metric([s[1:] for s in names]))

    def times_for(graph, targets, limit):
        # A full stations by nodes matrix is too large at city scale.
        batches = np.array_split(nearest, math.ceil(len(nearest) / 8))
        return np.vstack([dijkstra(graph, indices=ids, limit=limit)[:, targets] for ids in batches])

    changes = times_for(graph, nearest, 450) + gaps[:, None] / 1.32 + gaps[None, :] / 1.32
    transfers = [
        [[j, math.ceil(t)] for j, t in enumerate(row) if j != i and t <= 450]
        for i, row in enumerate(changes)
    ]
    access = []
    for g in (graph.T, graph):
        duration = times_for(g, anchors, 1100).T + gaps / 1.32
        access.append(
            [
                [
                    [int(j), math.ceil(row[j])]
                    for j in np.argsort(row)[:6]
                    if row[j] <= 1080 and gaps[j] <= 130
                ]
                for row in duration
            ]
        )
    print("walk access", max(gaps), [sum(bool(a) for a in table) for table in access])
    return dict(
        transfers=transfers,
        nodes=nearest.tolist(),
        access=access,
        **service,
    )
