"""Enrich the on-demand guide after guide_search.py. All input is local.
Usage: venue_details.py Chicago.osm.pbf community.geojson parks.html libraries.json murals.json landmarks.json
See PLANNER.md for public sources. Keeps existing OSM IDs and coordinates stable.
"""
import gzip
import hashlib
import html
import json
import math
from pathlib import Path
import re
import sys

import osmium
import shapely as geo

root = Path(__file__).resolve().parents[1]
manifest = root / "src/data/citywide.json"
folder = root / "public/riverglass-city"
source, communities, parks_file, libraries_file, murals_file, landmarks_file = map(Path, sys.argv[1:7])
read = lambda path: json.loads(path.read_bytes())
meta = read(manifest)
if hashlib.sha256(source.read_bytes()).hexdigest() != meta["pbf"]:
    raise ValueError("Use the same Chicago extract as the map")
old = folder / meta["guide"]
guide = json.loads(gzip.decompress(old.read_bytes()))
if any(len(row) in (6, 9) for row in guide.values()):
    raise ValueError("Start from the guide_search.py output")
places = {p["id"]: (p["name"], *p["point"]) for p in read(root / "src/data/chicago.json")["places"]}
places.update({key: (name, x, y) for key, name, _, x, y in meta["places"]})
places.update({k: (v[5], float(v[6]), float(v[7])) for k, v in guide.items() if len(v) == 8})
areas = read(communities)["features"]
tree = geo.STRtree([geo.geometry.shape(a["geometry"]) for a in areas])
names = [a["properties"]["community"].title().replace("O'Hare", "O’Hare")
         .replace("Mckinley", "McKinley").replace("Ohare", "O’Hare") for a in areas]
assert set(names) == set(read(root / "src/data/areas.json"))


def area(x, y):
    matches = tree.query(geo.Point(x, y), predicate="intersects")
    return names[matches[0]] if len(matches) else ""


def clean(text, limit=120):
    return " ".join(re.sub("[<>|]", "", text).split())[:limit]


def add(key, name, kind, x, y, address="", hours=""):
    zone = area(x, y)
    if not zone or key in guide or not name:
        return
    guide[key] = [zone, kind, "", clean(address), hours, clean(name), str(round(x, 6)), str(round(y, 6))]
    places[key] = (name, x, y)


# Only include positive, explicitly mapped dietary options. A wheelchair tag
# refers to the venue, never to the sidewalk, transfer, or entrance route.
labels = {
    "diet:vegan": "Vegan", "diet:vegetarian": "Vegetarian", "diet:gluten_free": "Gluten-free",
    "diet:halal": "Halal", "diet:kosher": "Kosher", "diet:lactose_free": "Lactose-free",
    "outdoor_seating": "Outdoor seating", "indoor_seating": "Indoor seating",
    "live_music": "Live music", "highchair": "High chairs", "changing_table": "Changing table",
    "internet_access": "Wi-Fi", "dog": "Dogs welcome", "takeaway": "Takeout",
    "rooftop": "Rooftop", "beer_garden": "Beer garden",
}
access = {"yes": "Wheelchair access", "limited": "Limited wheelchair access",
          "no": "No wheelchair access"}
facilities = {"playground": "Playground", "dog_park": "Dog area", "swimming_pool": "Swimming pool",
              "skate_park": "Skate park", "sports_centre": "Sports center",
              "water_park": "Water park", "ice_rink": "Ice rink",
              "fitness_station": "Fitness equipment", "picnic_table": "Picnic tables"}
sports = {"tennis", "baseball", "basketball", "soccer", "volleyball", "skateboard",
          "chess", "pickleball", "cricket", "table_tennis", "running", "golf", "beachvolleyball"}
points, activities, polygons, ids = [], [], [], []
details = {}
reader = osmium.FileProcessor(str(source)).with_locations().with_filter(
    osmium.filter.EntityFilter(osmium.osm.NODE | osmium.osm.WAY)).with_filter(
    osmium.filter.KeyFilter("amenity", "tourism", "shop", "leisure", "sport", "historic",
                            "wheelchair", "outdoor_seating", "cuisine"))
for e in reader:
    key = ("node/" if e.is_node() else "way/") + str(e.id)
    if key not in guide:
        key = "poi/" + key
    t = dict(e.tags)
    if t.get("access") in ("private", "no", "members", "permit") or any(
            t.get(k) == "yes" for k in ("disused", "abandoned", "vacant", "demolished")):
        continue
    leisure = t.get("leisure", "")
    amenity = t.get("amenity", "")
    if key not in guide or guide[key][1] == "park":
        feature = facilities.get(leisure)
        if leisure in ("pitch", "track") and t.get("sport") in sports:
            feature = "Beach volleyball" if t["sport"] == "beachvolleyball" else t["sport"].replace("_", " ").capitalize()
        typ = ""
        if t.get("name"):
            if t.get("historic") == "memorial":
                typ = "memorial"
            elif amenity in ("community_centre", "public_bookcase", "events_venue", "exhibition_centre"):
                typ = amenity
            elif amenity in ("bar", "pub"):
                typ = amenity
        if not feature and not typ and key not in guide:
            continue
        if e.is_node():
            pt = geo.Point(e.lon, e.lat)
        elif e.is_closed() and len(e.nodes) > 3:
            ring = [(n.lon, n.lat) for n in e.nodes if n.location.valid()]
            if len(ring) < 4:
                continue
            poly = geo.Polygon(ring)
            pt = poly.representative_point()
            if key in guide and guide[key][1] == "park" and poly.is_valid:
                ids.append(key)
                polygons.append(poly)
        else:
            continue
        if feature:
            points.append(pt)
            activities.append(feature)
        if typ and key not in guide:
            address = " ".join(t.get(k, "") for k in ("addr:housenumber", "addr:street"))
            hours = t.get("opening_hours", "")
            add(key, t["name"], typ, pt.x, pt.y, address, hours if len(hours) <= 512 else "")
    if key not in guide:
        continue
    if t.get("cuisine") and not guide[key][2]:
        guide[key][2] = clean(t["cuisine"].replace("_", " ").replace(";", ", "), 74)
    tags = []
    if t.get("wheelchair") in access:
        tags.append(access[t["wheelchair"]])
    for tag, label in labels.items():
        if t.get(tag) in (("wlan",) if tag == "internet_access" else ("yes", "only")):
            tags.append(label)
    if tags:
        details[key] = tags

# Count each kind of amenity once and only inside an actual park polygon.
facilities_tree = geo.STRtree(points)
for key, polygon in zip(ids, polygons):
    found = {activities[i] for i in facilities_tree.query(polygon, predicate="contains")}
    if found:
        details.setdefault(key, []).extend(sorted(found))


def distance(x, y, pair):
    return math.hypot((x - pair[0]) * 83000, (y - pair[1]) * 111100)


def terms(s):
    return set(re.findall(r"[a-z0-9]+", s.lower())) - {"park", "playlot", "playground", "the", "no", "number"}


# Match public Park Finder marker IDs to mapped parks using both name and
# proximity. Keep a new pin for genuinely separate parks. Never reuse the
# same marker twice or treat a coincident name alone as a match.
markers = re.findall(
    r'data-lat="([0-9.]+)" data-lng="([-0-9.]+)"[^>]+typeof="Place">.{0,420}?'
    r'<h2 class="location-title" property="name">([^<]+)</h2>.{0,150}?/geolocation-ajax-popup/(\d+)/',
    parks_file.read_text(encoding="utf8"), re.S)
assert len(markers) >= 600
types = {k: typ for k, _, typ, *_ in meta["places"]}
types.update({p["id"]: p["type"] for p in read(root / "src/data/chicago.json")["places"]})
parks = {k: places[k] for k, v in guide.items() if (v[1] or types.get(k)) in ("park", "playground", "garden", "beach", "nature_reserve")}
used = set()
for lat, lon, label, marker in markers:
    name = clean(html.unescape(label))
    x, y = float(lon), float(lat)
    zone = area(x, y)
    if not zone or name.startswith(("Offsite", "Park No.")):
        continue
    words = terms(name)
    near = sorted((distance(x, y, pos), k) for k, (n, *pos) in parks.items()
                  if abs(y - pos[1]) < .012 and abs(x - pos[0]) < .016)
    matches = [k for d, k in near if d <= 1300 and k not in used and
               (words.issubset(terms(parks[k][0])) or terms(parks[k][0]).issubset(words))
               and words.intersection(terms(parks[k][0]))]
    if matches:
        key = min(matches, key=lambda k: (int(guide[k][1] == "playground"), distance(x, y, parks[k][1:])))
    elif near and (near[0][0] < 90 or any(
            d <= 600 and words.intersection(terms(parks[k][0])) for d, k in near)):
        continue
    else:
        key = "poi/park/" + marker
        add(key, name, "park", x, y)
    used.add(key)
    details.setdefault(key, []).insert(0, "park:" + marker)

# Decode only schedules explicitly recognized in the branch directory.
def usual_hours(text):
    normalized = " ".join(text.replace("Tues.", "Tue.").replace("Thurs.", "Thu.").split())
    patterns = {
        "Mon. & Wed., 10-6; Tue. & Thu., Noon-8; Fri. & Sat., 9-5; Sun., 1-5":
            "Mo,We 10:00-18:00; Tu,Th 12:00-20:00; Fr,Sa 09:00-17:00; Su 13:00-17:00",
        "Mon. & Wed., Noon-8; Tue. & Thu., 10-6; Fri. & Sat., 9-5; Sun., 1-5":
            "Mo,We 12:00-20:00; Tu,Th 10:00-18:00; Fr,Sa 09:00-17:00; Su 13:00-17:00",
        "Mon. - Thu., 9-8; Fri. & Sat., 9-5; Sun., 1-5":
            "Mo-Th 09:00-20:00; Fr-Sa 09:00-17:00; Su 13:00-17:00",
        "Mon.- Thu., 10-6 Fri. & Sat., 9-5; Sun., 1-5":
            "Mo-Th 10:00-18:00; Fr-Sa 09:00-17:00; Su 13:00-17:00",
    }
    return patterns.get(normalized, "")


for library in read(libraries_file):
    loc = library.get("location")
    if not loc or "closed" in library["service_hours"].lower():
        continue
    link = re.fullmatch(r"https://www.chipublib.org/locations/(\d+)/?", library["website"]["url"])
    if not link:
        continue
    branch = link[1]
    key = "poi/library/" + branch
    name = library["branch_"]
    x, y = float(loc["longitude"]), float(loc["latitude"])
    hours = usual_hours(library["service_hours"])
    if branch == "34":
        key = "way/28292694"
        assert distance(x, y, places[key][1:]) < 200
        guide[key] = [area(x, y), "library", "", clean(library["address"]), hours]
    else:
        if "library" not in name.lower():
            name += " Branch Library"
        add(key, name, "library", x, y, library["address"], hours)
    if key in guide:
        details.setdefault(key, []).insert(0, "library:" + branch)

# Public art is a possible street view. No copyrighted images, prose from
# artists, or assumptions about admission or continued installation.
def nearby(name, x, y):
    words = terms(name)
    if not words:
        return True
    for n, a, b in places.values():
        if abs(b - y) > .002 or abs(a - x) > .003:
            continue
        dist = distance(x, y, (a, b))
        if dist > 180:
            continue
        other = terms(n)
        if other and (words.issubset(other) or other.issubset(words)):
            return True
    return False


for mural in read(murals_file):
    name = clean(mural.get("artwork_title", ""))
    mid = mural["mural_registration_id"]
    if not name or "untitled" in name.lower() or not mid.isdigit() or not mural.get("latitude"):
        continue
    if re.search(r"\b(indoor|inside|interior|lobby|temporary|removed|demolished)\b",
                 mural.get("location_description", ""), re.I):
        continue
    x, y = float(mural["longitude"]), float(mural["latitude"])
    if nearby(name, x, y):
        continue
    key = "poi/mural/" + mid
    add(key, name, "mural", x, y, mural.get("street_address", ""))
    if key in guide:
        details[key] = ["mural:" + mid]
        year = mural.get("year_installed", "")
        if re.fullmatch(r"(19|20)\d\d", year):
            details[key].append("Installed " + year)


for landmark in read(landmarks_file):
    name = clean(landmark["name"])
    mid = re.fullmatch(r"L-\s*(\d+)", landmark["id"])
    if not mid or re.search(r"house|home|apartment|residence|flat\b|school|@|housing|cottage|dwelling", name, re.I):
        continue
    pt = geo.geometry.shape(landmark["the_geom"]).representative_point()
    if nearby(name, pt.x, pt.y):
        continue
    key = "poi/landmark/" + mid[1]
    add(key, name, "historic_exterior", pt.x, pt.y, landmark.get("address", ""))
    if key in guide:
        details[key] = ["landmark:" + mid[1]]
        built = landmark.get("date_built", "")
        if re.fullmatch(r"\d{4}([–-]\d{2,4})?", built):
            details[key].append("Built " + built)

# The district publishes a separate pin for this indoor destination.
# https://www.chicagoparkdistrict.com/parks-facilities/fuller-fieldhouse
add("poi/fieldhouse/1071", "Fuller Fieldhouse", "fieldhouse", -87.634541, 41.812249, "331 W. 45th St")
details["poi/fieldhouse/1071"] = ["fieldhouse:1071", "Fitness center", "Gymnasiums", "Auditorium"]

for key, tags in details.items():
    row = guide[key]
    if len(row) == 4:
        row.append("")
    row.append("|".join(tags))
coverage = {guide[k][0] for k, v in details.items() if v[0].startswith("park:")}
print("Parks", len(used), "communities", len(coverage), "missing", set(names) - coverage)
print("Total", len(guide), "enriched", len(details), "libraries", sum(v[0].startswith("library:") for v in details.values()))
assert coverage == set(names)
packed = gzip.compress(json.dumps(guide, separators=(",", ":"), ensure_ascii=False).encode(), compresslevel=7, mtime=0)
name = "guide-" + hashlib.sha256(packed).hexdigest()[:16] + ".bin"
(folder / name).write_bytes(packed)
manifest.write_bytes(manifest.read_bytes().replace(meta["guide"].encode(), name.encode()))
print("Guide bytes", old.stat().st_size, "->", len(packed), name, "replaces", old.name)
