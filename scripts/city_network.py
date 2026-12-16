"""Build separate, column-oriented, directed city networks. No runtime APIs."""

from pathlib import Path
from array import array
import numpy as np
from scipy.sparse.csgraph import connected_components
from scipy.sparse import csr_matrix
from street_access import road_speeds, foot_cost, forbidden
import sys, json

out = Path(sys.argv[1])


def rows(name):
    with (out / (name + ".jsonl")).open(encoding="utf8") as f:
        for line in f:
            yield json.loads(line)


def main(road):
    ends = set()
    for way, t, row in rows("highways"):
        if t.get("bridge") == "movable":
            ends.update((row[0][0], row[-1][0]))
    bridge_approach = set()
    for way, t, row in rows("highways"):
        if row[0][0] in ends:
            bridge_approach.update(n[0] for n in row[:5])
        if row[-1][0] in ends:
            bridge_approach.update(n[0] for n in row[-5:])
    blocked = {}
    lights = set()
    for k, t in rows("node"):
        if t.get("highway") == "traffic_signals" or (
            not road and t.get("crossing") == "traffic_signals"
        ):
            lights.add(k)
        if road:
            mask = forbidden(t)
            if t.get("barrier") in ("fence", "wall", "block", "bollard", "cycle_barrier", "gate") or (
                t.get("barrier") == "lift_gate" and k not in bridge_approach
            ):
                mask |= 1
                if t["barrier"] in ("wall", "fence", "block"):
                    mask |= 2
            if mask:
                blocked[k] = mask
        elif (
            t.get("access") in ("no", "private")
            or t.get("foot") in ("no", "private")
            or t.get("barrier") in ("wall", "fence")
        ):
            blocked[k] = 1
    vertex, ways = {}, {}
    xy = array("i")
    links = array("i")

    def num(p):
        k, x, y = p
        if k not in vertex:
            vertex[k] = len(vertex)
            xy.extend([round(x * 1e7), round(y * 1e7)])
        return vertex[k]

    def allows(direction, reverse):
        return direction not in ("yes", "true", "1") if reverse else direction != "-1"

    for way, t, row in rows("highways"):
        profile = road_speeds(t) if road else foot_cost(t)
        if not profile:
            continue
        if road:
            speed, bike, pref, forward, bicycle = profile
            if not speed and not bike:
                continue
            w = ways.setdefault(way, len(ways))
        for a, b in zip(row, row[1:]):
            if a[0] == b[0]:
                continue
            denied = blocked.get(a[0], 0) | blocked.get(b[0], 0)
            for u, v, rev in [(a, b, False), (b, a, True)]:
                if road:
                    car = round(speed) if allows(forward, rev) and not denied & 1 else 0
                    cycle = bike if allows(bicycle, rev) and not denied & 2 else 0
                    if car or cycle:
                        links.extend((num(u), num(v), car, cycle, pref, w))
                elif not denied and allows(t.get("oneway:foot"), rev):
                    links.extend((num(u), num(v), profile))
    rules = []
    if road:
        for t, ref in json.loads((out / "rules.json").read_bytes()):
            if ref.get("via") not in vertex or ref.get("from") not in ways or ref.get("to") not in ways:
                continue
            for mode, tag in [(1, "motorcar"), (2, "bicycle")]:
                value = t.get("restriction:" + tag, t.get("restriction", ""))
                if tag in t.get("except", "") or not value.startswith(("no_", "only_")):
                    continue
                rules.append(
                    [
                        vertex[ref["via"]],
                        ways[ref["from"]],
                        ways[ref["to"]],
                        mode,
                        int(value.startswith("only_")),
                        int(value == "no_u_turn"),
                    ]
                )
    signals = np.array([vertex[k] for k in lights if k in vertex], dtype="i")
    del vertex, ways, blocked, lights
    pts = np.frombuffer(xy, dtype="i").reshape(-1, 2)
    e = np.frombuffer(links, dtype="i").reshape(-1, 6 if road else 3)

    def largest(edges):
        a, b = edges[:, :2].T
        graph = csr_matrix((np.ones(len(a), dtype="b"), (a, b)), shape=(len(pts), len(pts)))
        _, labels = connected_components(graph, directed=True, connection="strong")
        counts = np.bincount(labels)
        if not road:
            # Keep local paths cut off from downtown, e.g. the airport
            # terminals. Never invent a connection to the main streets.
            return np.flatnonzero(counts[labels] >= 12)
        return np.flatnonzero(labels == counts.argmax())

    if road:
        mainCar = largest(e[e[:, 2] > 0])
        mainBike = largest(e[e[:, 3] > 0])
    else:
        ids = largest(e)
        remap = np.full(len(pts), -1, dtype="i")
        remap[ids] = np.arange(len(ids))
        pts = pts[ids]
        signals = remap[signals]
        signals = signals[signals >= 0]
        e[:, :2] = remap[e[:, :2]]
        e = e[np.min(e[:, :2], axis=1) >= 0]
        # Collapse duplicate directed edges to the lowest cost.
        e = e[np.lexsort((e[:, 2], e[:, 1], e[:, 0]))]
        e = e[np.r_[True, np.any(e[1:, :2] != e[:-1, :2], axis=1)]]
    name = "motor" if road else "foot"
    np.savez(
        out / (name + ".npz"),
        pts=pts,
        e=e[np.argsort(e[:, 0], kind="stable")],
        signals=signals,
        rules=np.asarray(rules, dtype="i"),
        **(dict(car=mainCar, bike=mainBike) if road else {})
    )
    print(name, len(pts), len(e), "signals", len(signals), "rules", len(rules), flush=True)


if __name__ == "__main__":
    main(False)
    if "--foot-only" not in sys.argv:
        main(True)
