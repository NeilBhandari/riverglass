"""Build temporary Valhalla tiles from the SAME extract as prepare.py. No service calls."""
import json, os, sys, subprocess, tempfile
from pathlib import Path
from xml.etree import ElementTree
import osmium, valhalla
from valhalla.utils import decode_polyline

osm=Path(sys.argv[1]).resolve()
out=Path(__file__).resolve().parents[1]/'src'/'data'/'walk.json'
entrances=['10933400260','10943130731','11810338173','7022740762']
nodes={a.get('id'):[float(a.get('lon')),float(a.get('lat'))] for a in ElementTree.parse(osm).findall('node')}
with tempfile.TemporaryDirectory() as tmp:
    path=Path(tmp)
    with osmium.SimpleWriter(path/'map.osm.pbf') as w:
        for obj in osmium.FileProcessor(osm): w.add(obj)
    tiles=path/'tiles'
    tiles.mkdir()
    config=valhalla.get_config('',tiles)
    config['mjolnir'].update(concurrency=2,hierarchy=False,shortcuts=False)
    f=path/'valhalla.json'
    f.write_text(json.dumps(config))
    binary=valhalla.PYVALHALLA_DIR/'bin'/('valhalla_build_tiles.exe' if os.name=='nt' else 'valhalla_build_tiles')
    env=dict(os.environ)
    if os.name=='nt': env['PATH']=str(valhalla.PYVALHALLA_DIR.parent/'pyvalhalla.libs')+os.pathsep+env['PATH']
    subprocess.run([binary,'-c',f,'map.osm.pbf'],cwd=tmp,env=env,check=True)
    router=valhalla.Actor(str(f))
    trip=router.route({'costing':'pedestrian','locations':[{'lon':nodes[n][0],'lat':nodes[n][1]} for n in entrances]})['trip']
    print(trip['summary'])
    result=dict(entrances=[dict(id='node/'+n,point=nodes[n]) for n in entrances],engine='Valhalla '+valhalla.__version__,
                meters=round(trip['summary']['length']*1000),seconds=round(trip['summary']['time']),
                legs=[dict(points=decode_polyline(l['shape']),seconds=round(l['summary']['time'])) for l in trip['legs']])
    out.write_text(json.dumps(result,separators=(',',':')))
    if '--planner' in sys.argv[2:]:
        from planner_routes import generate
        generate(router, out.parent)
    del router

