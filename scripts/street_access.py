denied = {
    "private",
    "no",
    "customers",
    "delivery",
    "destination",
    "agricultural",
    "permit",
    "use_sidepath",
}


def forbidden(t):
    access = t.get("vehicle", t.get("access"))
    car = t.get("motorcar", t.get("motor_vehicle", access)) in denied
    bike = t.get("bicycle", access) in denied | {"dismount"}
    return int(car) + 2 * int(bike)


# Planning speeds in km/h, capped by any lower posted limit.
speeds = dict(
    primary=27,
    secondary=23,
    tertiary=21,
    residential=17,
    service=10,
    living_street=9,
    unclassified=17,
    trunk=34,
    motorway=44,
)
paths = {"path", "footway", "pedestrian", "cycleway"}


def road_speeds(t):
    hw = t.get("highway", "").removesuffix("_link")
    if (
        hw not in set(speeds) | paths
        or t.get("area") == "yes"
        or t.get("indoor") == "yes"
        or "construction" in t
    ):
        return
    if hw == "service" and t.get("service") != "alley":
        return
    mask = forbidden(t)
    forward = t.get("oneway", "yes" if hw == "motorway" or t.get("junction") == "roundabout" else "no")
    bicycle = t.get("oneway:bicycle", forward)
    if any(v.startswith("opposite") for k, v in t.items() if k.startswith("cycleway")):
        bicycle = "no"
    speed = speeds.get(hw, 0)
    if mask & 1 or hw in paths:
        speed = 0
    if t["highway"].endswith("_link"):
        speed = min(speed, 19)
    raw = t.get("maxspeed", "").lower()
    try:
        speed = min(speed, float(raw.split()[0]) * (1.609 if "mph" in raw else 1))
    except (IndexError, ValueError):
        pass
    bike = 15 if hw not in paths else 16 if hw == "cycleway" else 11
    if hw in ("trunk", "motorway") or mask & 2 or t.get("motorroad") == "yes":
        bike = 0
    if hw in paths - {"cycleway"} and t.get("bicycle") not in ("yes", "designated", "permissive"):
        bike = 0
    lane = any(
        k.startswith("cycleway") and v in ("lane", "track", "shared_lane", "opposite_lane")
        for k, v in t.items()
    )
    cost = 8 if hw == "cycleway" or lane else 14 if hw in ("primary", "secondary") else 10
    return speed, bike, cost, forward, bicycle


def foot_cost(t):
    paths = {"footway", "pedestrian", "steps", "path", "living_street"}
    roads = {"residential", "service", "unclassified", "tertiary", "secondary", "primary"}
    hw = t.get("highway")
    if hw not in paths | roads:
        return
    if t.get("access") in ("private", "no", "customers", "delivery", "permit", "destination") and t.get(
        "foot"
    ) not in ("yes", "designated", "permissive"):
        return
    if (
        t.get("foot") in ("private", "no", "use_sidepath")
        or t.get("indoor") == "yes"
        or t.get("area") == "yes"
        or "construction" in t
    ):
        return
    if hw in roads and (t.get("sidewalk") in ("no", "none", "separate") or t.get("motorroad") == "yes"):
        return
    if hw == "service" and t.get("service") != "alley":
        return
    if hw in ("primary", "secondary", "tertiary") and t.get("sidewalk") not in (
        "yes",
        "both",
        "left",
        "right",
    ):
        return
    if t.get("location") == "underground" or t.get("tunnel") not in (None, "no", "building_passage"):
        return
    return 165 if hw == "steps" else 145 if hw in roads else 100
