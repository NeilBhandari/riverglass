"""Update scheduled service without moving any of the station walk anchors."""
import gzip
import hashlib
import json
from pathlib import Path
import sys

from timetable import service_data

root = Path(__file__).resolve().parents[1]
data = root / "src/data"
folder = root / "public/riverglass-city"


def pack(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def refresh(gtfs, old, bounds):
    service = service_data(gtfs, bounds)
    # The order of stations in stop_times may change between feeds. All street
    # connectors and local routing tiles refer to the original station indices.
    ids = {tuple(s): i for i, s in enumerate(old["stations"])}
    if set(ids) != set(map(tuple, service["stations"])) or len(ids) != len(service["stations"]):
        raise ValueError("Station changes require rebuilding the walking connections")
    remap = [ids[tuple(s)] for s in service.pop("stations")]
    for shape in service["shapes"]:
        shape[0], shape[1] = remap[shape[0]], remap[shape[1]]
    if not service["departures"] or max(service["dates"]) < max(old["dates"]):
        raise ValueError("Empty or older schedule")
    return {**old, **service}


if __name__ == "__main__":
    gtfs = Path(sys.argv[1])
    central = data / "rail.json"
    manifest = data / "citywide.json"
    city = json.loads(manifest.read_bytes())
    previous = folder / city["rail"]
    bounds = json.loads((data / "chicago.json").read_bytes())["groundBounds"]
    core = refresh(gtfs, json.loads(central.read_bytes()), bounds)
    rail = refresh(gtfs, json.loads(gzip.decompress(previous.read_bytes())),
                   [-88.006, 41.643, -87.398, 42.093])
    if rail["feed"] != core["feed"]:
        raise ValueError("Feed changed during refresh")
    raw = gzip.compress(pack(rail), compresslevel=7, mtime=0)
    city["rail"] = "cta-" + hashlib.sha256(raw).hexdigest()[:16] + ".bin"
    city["feed"] = rail["feed"]
    (folder / city["rail"]).write_bytes(raw)
    central.write_bytes(pack(core))
    manifest.write_bytes(pack(city))
    print("New asset", city["rail"], "replaces", previous.name)
