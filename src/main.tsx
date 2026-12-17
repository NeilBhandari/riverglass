import cityAreas from './data/areas.json' with { type: 'json' }
import { citywide, extraPlaces, villagePlaces } from './cityData.ts'
import { civicId, guideOptions, matchesFilter, venueInfo } from './venueInfo.ts'
import { VenueNotes } from './VenueNotes.tsx'
import { weeklyLabel } from './hours.ts'
import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  BedDouble,
  BookOpen,
  Trees,
  Palette,
  Martini,
  Music,
  Bookmark,
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Clock3,
  Compass,
  Footprints,
  FolderOpen,
  Info,
  LocateFixed,
  MapPin,
  Minus,
  Landmark,
  Mouse,
  MousePointer2,
  PanelLeftClose,
  Pause,
  Play,
  Plus,
  Rotate3d,
  RotateCcw,
  Search,
  Sparkles,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Utensils,
  X,
} from 'lucide-react'
import { gsap } from 'gsap'
import { Skyline, Presets, PortfolioLink } from './skyline.tsx'
import { view, pin, type Marker, type Playback } from './viewer.ts'
import { type Building, type Point, crown } from './geo.ts'
import { city, stops, placesByBuilding } from './district.ts'
import {
  type Item,
  getItem,
  readSaved,
  searchIds,
  storeSaved,
  walkItems,
  distance,
} from './discovery.ts'
import { walk, duration } from './walk.ts'
import { attribution, external, Credits, pictures } from './credits.tsx'
import './style.css'
import type { Trace } from './routeTrack.ts'
import type { TripLayer } from './dayRoute.ts'
import { Planner } from './planner.tsx'
import {
  foodTypes,
  browsable,
  typeOf,
  cuisine,
  display,
  loadGuide,
  sectionOf,
  sections,
  within,
  summary,
  street,
  type Section,
} from './guide.ts'
import { centers, areaNames, villages } from '../shared/areas.ts'
import { fact } from './theme.ts'
import { useStays } from './stays.tsx'

const areas: Record<string, Point> = {
  'The Loop': [-87.6292, 41.8818],
  'West Loop': [-87.6536, 41.883],
  'Fulton Market': [-87.6517, 41.8868],
  Greektown: [-87.6476, 41.8784],
  'River North': [-87.6333, 41.8935],
  'Gold Coast': [-87.6287, 41.9049],
  'Old Town': [-87.6366, 41.9083],
  'South Loop': [-87.6269, 41.8706],
  'University Village': [-87.6504, 41.8707],
  'Lincoln Park': [-87.6364, 41.9215],
  'Wicker Park': [-87.6775, 41.9115],
  'Ukrainian Village': [-87.6819, 41.8958],
  'Near West Side': [-87.6742, 41.8807],
  Pilsen: [-87.6619, 41.857],
  Chinatown: [-87.6331, 41.8517],
  'Museum Campus': [-87.6144, 41.8647],
  Streeterville: [-87.6172, 41.8937],
  'Motor Row': [-87.624, 41.8533],
}
if (citywide) {
  const { Loop: loop, ...communities } = cityAreas
  Object.assign(areas, communities, villages, {
    'The Loop': loop,
    Andersonville: [-87.668, 41.98],
    Bronzeville: [-87.619, 41.816],
    'Garfield Park': [-87.718, 41.884],
    'Little Village': [-87.713, 41.844],
    Midway: [-87.738, 41.7866],
    'O’Hare': [-87.9042, 41.9777],
    Wrigleyville: [-87.6564, 41.9475],
  })
}
const landmarks = [
  ...(citywide
    ? [
        'station/40890',
        'station/40930',
        'relation/17379974',
        'way/163779324',
        'way/24826230',
        'way/210701534',
        'way/1285780677',
        'way/125667497',
      ]
    : []),
  'relation/20437366',
  'way/130147025',
  'way/181379030',
  'way/561821879',
  'relation/5328430',
  'way/5732180',
  'way/205221993',
  'way/24800238',
  'way/24825537',
  'relation/17430414',
  'way/24825591',
  'relation/16699535',
  'way/190835367',
  'relation/5240880',
  'way/202372249',
  'way/381265570',
  'way/148902944',
  'way/28292694',
  'way/380868216',
  'way/23888253',
  'way/137060274',
  'relation/1870546',
  'way/224231352',
  'way/28293211',
  'relation/15899437',
  'way/126978545',
  ...stops.map((b) => b.id),
]
  .map(getItem)
  .sort((a, b) => a.name.localeCompare(b.name))
// Show nearby map records immediately, independently of the renderer cache.
function nearbyPlaces(name: string) {
  const point = areas[name]
  const local = (Object.hasOwn(villages, name) ? villagePlaces : city.places)
    .map((p) => getItem(p.id))
    .filter((p) => p.kind !== 'hotel' && p.kind !== 'bicycle_rental' && p.name !== name)
    .map((item) => ({ item, d: distance(point, item.point) }))
    .sort((a, b) => a.d - b.d)
  const pick = (types: string[], radius: number) =>
    local.filter((p) => p.d <= radius && types.includes(p.item.kind))
  const sights = pick(
    ['museum', 'park', 'landmark', 'theatre', 'gallery', 'arts_centre', 'mall', 'cinema'],
    Object.hasOwn(villages, name) ? 2600 : 475,
  ).slice(0, 2)
  const choices = [...sights, ...pick(['cafe'], 350).slice(0, 1), ...pick(['restaurant'], 500), ...local]
  const seen = new Set<string>()
  const places: Item[] = []
  for (const { item } of choices) {
    if (seen.has(item.name)) continue
    places.push(item)
    seen.add(item.name)
    if (places.length === 4) break
  }
  return places
}
const tabs = ['Explore', 'Guide', 'Hotels', 'Saved'] as const
type Tab = (typeof tabs)[number]
const stopIndex = (item: Item) => stops.findIndex((b) => b.id === item.id)
function Icon({ kind }: { kind: string }) {
  const Type =
    kind === 'hotel'
      ? BedDouble
      : kind === 'library' || kind === 'public_bookcase'
        ? BookOpen
        : ['mural', 'artwork', 'gallery'].includes(kind)
          ? Palette
          : ['park', 'playground', 'nature_reserve', 'garden'].includes(kind)
            ? Trees
            : ['historic_exterior', 'historic', 'memorial', 'museum'].includes(kind)
              ? Landmark
              : ['jazz', 'blues', 'music_venue'].includes(kind)
                ? Music
                : ['bar', 'pub', 'nightclub'].includes(kind)
                  ? Martini
                  : foodTypes.has(kind)
                    ? Utensils
                    : Building2
  return <Type size={20} />
}
function logo() {
  return (
    <svg aria-hidden="true" width="34" height="34" viewBox="0 0 36 36" fill="none">
      <path fill="#1156ec" d="M2 10 12 4v23L2 33z" />
      <path fill="#659cff" d="m12 4 12 6v22l-12-5z" />
      <path fill="#174fe0" d="M24 10 34 4v22l-10 6z" />
      <path d="m2 23 10-9 12 6 10-10v5l-10 9-12-6-10 9z" fill="#fff" />
    </svg>
  )
}
const describe = (i: Item) => i.building?.address || i.kind[0].toUpperCase() + i.kind.slice(1)
function App() {
  const root = useRef<HTMLDivElement>(null),
    engine = useRef<ReturnType<typeof view> | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const [area, setArea] = useState('')
  const [tab, setTab] = useState<Tab>('Explore'),
    [query, setQuery] = useState('')
  const [detail, setDetail] = useState<Item>()
  const [closed, setClosed] = useState(false),
    [wide, setWide] = useState(false)
  const [skyIndex, setSkyIndex] = useState(0)
  const [hour, setHour] = useState(12)
  const daylight = useRef({ hour: 12 })
  const inSky = skyIndex >= 0
  const dark = hour >= 18.85,
    [info, setInfo] = useState(false)
  const [noGL, setNoGL] = useState(false)
  const [settings, setSettings] = useState(false),
    [labels, setLabels] = useState(true),
    [high, setHigh] = useState(true)
  const [saved, setSaved] = useState(readSaved),
    [persist, setPersist] = useState(true)
  const [playback, setPlayback] = useState<Playback>()
  const [last, setLast] = useState(0)
  const stays = useStays((point) => engine.current?.neighborhood(point))
  const [planning, setPlanning] = useState(false)
  const [library, setShelf] = useState<boolean | string>(false)
  function setLibrary(value: boolean) {
    if (!value && location.hash.startsWith('#trip=')) {
      try {
        history.replaceState(history.state, '', location.pathname + location.search)
      } catch {
        /* file URLs */
      }
    }
    setShelf(value)
  }
  useEffect(() => {
    function receive() {
      if (location.hash.startsWith('#trip=')) {
        setPlanning(true)
        setShelf(location.hash)
      }
    }
    receive()
    window.addEventListener('hashchange', receive)
    return () => window.removeEventListener('hashchange', receive)
  }, [])
  const [tripLayer, setTripLayer] = useState<TripLayer>()
  const [target, setTarget] = useState<Item>()
  const editing = useRef(false)
  const itinerary = planning && tripLayer
  editing.current = !!itinerary
  function locate(item?: Item) {
    setTarget(item)
    if (!item) {
      engine.current?.focus()
      return
    }
    if (inSky) go(-1)
    engine.current?.focus(item.building, item.building ? undefined : item.point)
  }
  const trace = useCallback<Trace>(
    (point, ahead, snap, cinematic, color, close) => {
      if (point && snap) {
        setTarget(undefined)
        if (inSky) go(-1)
      }
      engine.current?.trace(point, ahead, snap, cinematic, color, close)
    },
    [inSky],
  )
  function tripOverview() {
    setClosed(false)
    setTarget(undefined)
    setDetail(undefined)
    setSettings(false)
    if (inSky) go(-1)
    else {
      engine.current?.focus()
      engine.current?.home()
    }
  }
  const [tripLabel, setTripLabel] = useState('Plan my trip')
  const planButton = planning ? null : (
    <>
      <button
        className="lib-shortcut panel-bg"
        aria-label="My trips"
        title="My trips"
        onClick={() => {
          setSettings(false)
          setPlanning(true)
          setLibrary(true)
        }}
      >
        <FolderOpen size={17} />
        <span>My trips</span>
      </button>
      <button
        className="start-trip"
        aria-label={tripLabel}
        title={tripLabel}
        onClick={() => {
          setPlanning(true)
          if (tripLayer) tripOverview()
          setSettings(false)
        }}
      >
        <Sparkles size={17} />
        <span>{tripLabel}</span>
      </button>
    </>
  )
  const play = !!playback
  const search = query.trim() !== ''
  const [section, setSection] = useState<Section>('Food')
  const [zone, setZone] = useState('')
  const [feature, setFeature] = useState('')
  const [food, setFood] = useState('')
  const [ready, setReady] = useState<boolean>()
  const browsing = tab === 'Guide' && !search
  const needsGuide = !!citywide && (planning || !!detail || search || tab !== 'Explore')
  useEffect(() => {
    if (needsGuide) void loadGuide().then(setReady)
  }, [needsGuide, tab])
  const listings = useMemo(() => {
    if (!browsing) return []
    return [...city.places, ...extraPlaces.values()]
      .map((p) => getItem(p.id))
      .filter((x) => browsable(x) && sectionOf(x) === section && (!zone || within(x, zone)))
  }, [section, zone, browsing, ready])
  const foodList = useMemo(
    () =>
      section === 'Food'
        ? [...new Set(listings.flatMap((i) => cuisine(i).split(', ')).filter(Boolean))].sort()
        : [],
    [listings, section],
  )
  const guide = useMemo(() => {
    const matches = listings.filter(
      (i) => matchesFilter(i, typeOf(i), feature) && (!food || cuisine(i).split(', ').includes(food)),
    )
    const center = centers[zone]
    return center
      ? matches.sort((a, b) => distance(center, a.point) - distance(center, b.point))
      : matches.sort((a, b) => a.name.localeCompare(b.name))
  }, [listings, feature, food, zone])
  const matches = useMemo(() => (query.trim() ? searchIds(query) : []), [query, ready])
  const [pageSize, setPageSize] = useState(48)
  const featured = tab === 'Explore' && !search
  const nearby = useMemo(() => (area ? nearbyPlaces(area) : []), [area])
  const list = search
    ? matches.slice(0, pageSize).map(getItem)
    : browsing
      ? guide.slice(0, pageSize)
      : tab === 'Hotels'
        ? stays.listings
        : tab === 'Saved'
          ? saved.map(getItem)
          : area
            ? nearby
            : walkItems
  function adjust(next: number, animate = false) {
    const clock = daylight.current
    gsap.killTweensOf(clock)
    function update() {
      engine.current?.timeOfDay(clock.hour)
      setHour(clock.hour)
    }
    if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      clock.hour = next
      update()
    } else gsap.to(clock, { hour: next, duration: 1.12, ease: 'power2.inOut', onUpdate: update })
  }
  function go(index: number) {
    setArea('')
    setSkyIndex(index)
    setSettings(false)
    setClosed(false)
    if (index >= 0) {
      setDetail(undefined)
      setQuery('')
      setWide(false)
      setTab('Explore')
    }
    engine.current?.mode(index)
  }
  function select(item?: Item, animate = true) {
    if (item) {
      setDetail(item)
      setClosed(false)
      setWide(false)
      engine.current?.focus(item.building, item.building ? undefined : item.point, animate)
    } else {
      setDetail(undefined)
      engine.current?.focus()
    }
  }
  function reset() {
    setArea('')
    setTarget(undefined)
    select()
    setTab('Explore')
    setQuery('')
    setWide(false)
    setSettings(false)
    engine.current?.home()
  }
  function changeTab(t: Tab) {
    setPageSize(48)
    setArea('')
    setQuery('')
    setTab(t)
    setWide(t !== 'Explore')
    select()
    engine.current?.home()
  }
  useEffect(() => {
    function picked(b?: Building) {
      if (editing.current) {
        if (b) setSkyIndex(-1)
        const item = b ? getItem(b.id) : undefined
        setTarget(item)
        engine.current?.focus(b)
        return
      }
      if (b) {
        setPlanning(false)
        setSkyIndex(-1)
      }
      select(b ? getItem(b.id) : undefined)
    }
    try {
      engine.current = view(root.current!, picked, setPlayback)
    } catch (e) {
      console.error(e)
      setSkyIndex(-1)
      document.getElementById('opening')?.remove()
      setNoGL(true)
    }
    return () => {
      gsap.killTweensOf(daylight.current)
      engine.current?.dispose()
    }
  }, [])
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (info) return
      if (planning) {
        if (e.key === 'Escape') {
          if (library) setLibrary(false)
          else setPlanning(false)
        }
        return
      }
      if (e.key === 'Escape') {
        if (inSky) {
          go(-1)
          return
        }
        if (play) engine.current?.exit()
        else if (settings) setSettings(false)
        else if (detail) {
          select()
          engine.current?.home()
        } else if (search) {
          setQuery('')
          input.current?.blur()
        } else setClosed((c) => !c)
      }
      if (e.key === '/' && !play && document.activeElement !== input.current) {
        e.preventDefault()
        if (inSky) go(-1)
        select()
        setClosed(false)
        setWide(true)
        requestAnimationFrame(() => input.current?.focus())
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  const pins = itinerary
    ? [...new Set([...(target ? [target.id] : []), ...itinerary.ids])].map(getItem)
    : play
      ? [walkItems[playback.stop]]
      : detail
        ? [detail]
        : featured
          ? list
          : list.slice(0, 6)
  const markers: Marker[] = pins.map((item) =>
    item.building
      ? { ...pin(item.building), key: item.id }
      : { key: item.id, point: item.point, alt: 3 },
  )
  useEffect(() => {
    engine.current?.layout(
      itinerary ? false : closed,
      !inSky && (labels || play || detail || (target && itinerary)) ? markers : [],
      featured && !inSky && !area,
      planning,
      itinerary || undefined,
    )
  }, [
    inSky,
    planning,
    itinerary,
    target,
    closed,
    labels,
    detail,
    query,
    area,
    tab,
    saved,
    play,
    playback?.stop,
    zone,
    section,
    ready,
    stays.anchor,
    stays.quotes,
    stays.priceFirst,
  ])
  function save(item: Item) {
    const next = saved.includes(item.id) ? saved.filter((id) => id !== item.id) : [...saved, item.id]
    setPersist(storeSaved(next))
    setSaved(next)
  }
  function bookmark(item: Item) {
    const on = saved.includes(item.id)
    return (
      <button
        className={'icon save ' + (on ? 'on' : '')}
        aria-label={(on ? 'Unsave ' : 'Save ') + item.name}
        aria-pressed={on}
        onClick={() => save(item)}
      >
        <Bookmark size={18} fill={on ? 'currentColor' : 'none'} />
      </button>
    )
  }
  function row(item: Item, index: number) {
    const order = stopIndex(item)
    return (
      <div key={item.id} className={'row ' + (featured && !area ? 'stop' : '')}>
        <button
          className="item"
          onClick={() => {
            setLast(index)
            select(item)
          }}
        >
          {featured && !area && <span className="num">{index + 1}</span>}
          {order >= 0 ? (
            <img src={pictures[order]} alt="" />
          ) : (
            <span className="thumb">
              <Icon kind={item.kind} />
            </span>
          )}
          <span className="text">
            <b>{item.name}</b>
            <span>
              {tab === 'Hotels' && !search
                ? stays.subtitle(item)
                : item.place && !featured
                  ? summary(item)
                  : describe(item)}
            </span>
          </span>
        </button>
        {bookmark(item)}
      </div>
    )
  }
  function details(item: Item) {
    const b = item.building,
      peak = b && crown(b),
      index = stopIndex(item)
    const official = fact(item)
    const site = official?.site ?? item.place?.site
    const related = ((b && placesByBuilding.get(b.id)) || []).filter((p) => p.id !== item.id)
    return (
      <div className="detail">
        <div className="back">
          <button
            onClick={() => {
              select()
              setWide(true)
              engine.current?.home()
              requestAnimationFrame(() =>
                document.querySelectorAll('.row')[last]?.scrollIntoView({ block: 'nearest' }),
              )
            }}
          >
            <ArrowLeft size={16} />
            Back to {search ? 'results' : tab.toLowerCase()}
          </button>
          {bookmark(item)}
        </div>
        {index >= 0 && <img alt={item.name} className={'hero img' + index} src={pictures[index]} />}
        <small>
          {index >= 0 ? 'Walk stop ' + (index + 1) + ' of 4' : item.place ? summary(item) : item.kind}
        </small>
        <h2>{item.name}</h2>
        {street(item) && (
          <p className="address">
            <MapPin size={15} />
            {street(item)}
          </p>
        )}
        {!b &&
          (item.id.startsWith('visit/') ? (
            <p>Routes end on a nearby street. Check the entrance on arrival.</p>
          ) : item.kind === 'park' ? (
            <p>The pin marks a point inside the park. Entrances may vary.</p>
          ) : (
            <p>Map point only. No unique building match.</p>
          ))}
        {item.kind === 'hotel' && stays.details(item)}
        {tripLayer && (
          <button
            className="next"
            onClick={() => {
              setPlanning(true)
              setDetail(undefined)
              locate(item)
            }}
          >
            Use in my trip
          </button>
        )}
        <VenueNotes item={item} />
        {official && (
          <p>
            {official.detail} {official.booking}
          </p>
        )}
        {item.place && !item.id.startsWith('station/') && (
          <p className="opening-times">{weeklyLabel(item.id)} · Confirm before visiting.</p>
        )}
        {site && (
          <a className="link" href={site} {...external}>
            Visit website <ArrowUpRight size={15} />
          </a>
        )}
        <dl>
          {peak && (
            <div>
              <dt>{peak.source}</dt>
              <dd>{peak.value} m</dd>
            </div>
          )}
          {b && item.id !== b.id && (
            <div>
              <dt>Building</dt>
              <dd>{b.name || b.address || b.id}</dd>
            </div>
          )}
          <div>
            <dt>Latitude</dt>
            <dd>{item.point[1].toFixed(6)}°</dd>
          </div>
          <div>
            <dt>Longitude</dt>
            <dd>{item.point[0].toFixed(6)}°</dd>
          </div>
          <div>
            {civicId.test(item.id) || item.id.startsWith('visit/') ? (
              <>
                <dt>Directory</dt>
                <dd>{venueInfo(item.id)?.source ?? 'Riverglass'}</dd>
              </>
            ) : (
              <>
                <dt>OpenStreetMap</dt>
                <dd>
                  <a
                    href={'https://www.openstreetmap.org/' + item.id.replace(/^poi\//, '')}
                    {...external}
                  >
                    {item.id} ↗
                  </a>
                </dd>
              </>
            )}
          </div>
          {peak && peak.volume !== b && (
            <div>
              <dt>Tallest part</dt>
              <dd>
                <a {...external} href={'https://www.openstreetmap.org/' + peak.volume.id}>
                  {peak.volume.id} ↗
                </a>
              </dd>
            </div>
          )}
        </dl>
        {related.length > 0 && (
          <>
            <h3>In this building</h3>
            {related.map((p) => (
              <button className="related" key={p.id} onClick={() => select(getItem(p.id))}>
                <Icon kind={p.type} />
                {p.name}
              </button>
            ))}
          </>
        )}
        {index >= 0 && (
          <button className="next" onClick={() => select(walkItems[(index + 1) % 4])}>
            Next stop · {walkItems[(index + 1) % 4].name}
          </button>
        )}
      </div>
    )
  }
  return (
    <main className={(dark ? 'night ' : '') + (planning ? 'planning ' : '') + (inSky ? 'with-sky' : '')}>
      <div className="scene" ref={root} />
      {noGL && (
        <div className="unavailable">
          3D requires WebGL 2. Enable hardware acceleration or open in a recent browser. Search and saved
          places still work.
        </div>
      )}
      {inSky && (
        <Skyline
          plan={planButton}
          logo={logo()}
          index={skyIndex}
          hour={hour}
          adjust={adjust}
          about={() => setInfo(true)}
          go={go}
        />
      )}
      {!noGL &&
        !inSky &&
        (labels || detail || play || (itinerary && target)) &&
        pins.map((item) => {
          const idx = itinerary ? itinerary.order.indexOf(item.id) : stopIndex(item)
          const chosen = itinerary ? item.id === target?.id : detail || play
          return (
            <button
              key={item.id}
              id={'marker-' + item.id}
              className={'marker ' + (idx < 0 ? 'other ' : '') + (chosen ? 'chosen' : '')}
              style={itinerary ? ({ '--route': itinerary.color } as React.CSSProperties) : undefined}
              aria-label={'Locate ' + item.name}
              onClick={() => {
                if (itinerary) {
                  locate(item)
                  return
                }
                if (!play) {
                  setPlanning(false)
                  select(item)
                }
              }}
              tabIndex={play ? -1 : 0}
              title={item.name}
            >
              <span className="num">{idx >= 0 ? idx + 1 : <Icon kind={item.kind} />}</span>
              <b>{item.name}</b>
            </button>
          )
        })}
      {!play && !inSky && (
        <>
          {!planning &&
            (!closed ? (
              <section
                className={'panel panel-bg ' + (wide ? 'open ' : '') + (detail ? 'viewing' : '')}
                aria-label="Travel guide"
              >
                <header>
                  <PortfolioLink />
                  <button className="brand" onClick={reset}>
                    {logo()}Riverglass
                  </button>
                  <button
                    className="icon expand"
                    aria-label={wide ? 'Minimize guide' : 'Expand guide'}
                    onClick={() => setWide(!wide)}
                  >
                    {wide ? <ChevronDown /> : <ChevronUp />}
                  </button>
                  <button
                    className="icon"
                    aria-label="Collapse guide"
                    title="Collapse guide"
                    onClick={() => setClosed(true)}
                  >
                    <PanelLeftClose size={20} />
                  </button>
                </header>
                {detail ? (
                  <div className="scroll">{details(detail)}</div>
                ) : (
                  <>
                    <div className="search">
                      <Search size={18} />
                      <input
                        aria-label="Search places"
                        ref={input}
                        value={query}
                        placeholder="Search this area"
                        onFocus={() => setWide(true)}
                        onChange={(e) => {
                          setPageSize(48)
                          setQuery(e.target.value)
                        }}
                      />
                      {query ? (
                        <button aria-label="Clear search" className="icon" onClick={() => setQuery('')}>
                          <X size={17} />
                        </button>
                      ) : (
                        <kbd>/</kbd>
                      )}
                    </div>
                    {!search && (
                      <nav className={citywide ? 'with-guide' : ''}>
                        {tabs.map((t, i) => {
                          if (!citywide && t === 'Guide') return null
                          const Symbol = [Compass, Utensils, BedDouble, Bookmark][i]
                          return (
                            <button key={t} aria-pressed={t === tab} onClick={() => changeTab(t)}>
                              <Symbol size={17} />
                              {t}
                            </button>
                          )
                        })}
                      </nav>
                    )}
                    <div className={'scroll ' + (featured ? 'featured' : '')} key={tab + query}>
                      {featured ? (
                        <div className="intro">
                          <label className="landmark-jump">
                            <MapPin size={15} /> Jump around Chicago <ChevronDown size={15} />
                            <select
                              aria-label="Jump to a landmark or neighborhood"
                              value=""
                              onChange={(event) => {
                                const value = event.target.value
                                if (areas[value]) {
                                  setArea(value)
                                  setWide(false)
                                  engine.current?.neighborhood(areas[value])
                                } else if (value) select(getItem(value), false)
                              }}
                            >
                              <option value="" disabled>
                                Choose a neighborhood or landmark
                              </option>
                              <optgroup label="Neighborhoods">
                                {Object.keys(areas)
                                  .filter((name) => !Object.hasOwn(villages, name))
                                  .sort()
                                  .map((name) => (
                                    <option key={name} value={name}>
                                      {name}
                                    </option>
                                  ))}
                              </optgroup>
                              {citywide && (
                                <optgroup label="Nearby villages">
                                  {Object.keys(villages).map((name) => (
                                    <option key={name} value={name}>
                                      {name}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                              <optgroup label="Landmarks">
                                {landmarks.map((item) => (
                                  <option value={item.id} key={item.id}>
                                    {item.name}
                                  </option>
                                ))}
                              </optgroup>
                            </select>
                          </label>
                          {area ? (
                            <>
                              <small>
                                {Object.hasOwn(villages, area)
                                  ? 'Village near O’Hare'
                                  : 'Neighborhood guide'}
                              </small>
                              <h1>{area}</h1>
                              <p>Places nearby</p>
                            </>
                          ) : (
                            <>
                              <small>Self-guided walk</small>
                              <h1>Riverfront icons</h1>
                              <div className="facts">
                                <span>
                                  <Footprints />
                                  {(walk.meters / 1609.344).toFixed(2)} mi
                                </span>
                                <i />
                                <span>
                                  <Clock3 />~{Math.round(walk.seconds / 60)} min
                                </span>
                                <i />
                                <span>
                                  <MapPin />4 stops
                                </span>
                              </div>
                            </>
                          )}
                        </div>
                      ) : (
                        <div className="intro">
                          <h2>
                            {browsing
                              ? 'Chicago guide'
                              : search
                                ? 'Search results'
                                : tab === 'Hotels'
                                  ? 'Chicago hotels'
                                  : 'Saved places'}
                          </h2>
                          <p>
                            {browsing
                              ? ready === false
                                ? 'Area details unavailable. Showing map listings.'
                                : ready === undefined
                                  ? 'Loading guide…'
                                  : list.length
                                    ? guide.length +
                                      ' places' +
                                      (zone ? ' · Nearest to center first' : ' · Across Chicago')
                                    : 'No listed match here. Try another area or clear your filters.'
                              : search
                                ? matches.length + ' matches'
                                : tab === 'Hotels'
                                  ? list.length + ' map listings · Straight-line distances'
                                  : saved.length
                                    ? 'Stored in this browser.'
                                    : 'Use the bookmark on a place to save it here.'}
                          </p>
                          {browsing && (
                            <div className="stays">
                              <label className="near">
                                <MapPin size={16} />
                                Area
                                <select
                                  aria-label="Guide area"
                                  value={zone}
                                  disabled={!ready}
                                  onChange={(e) => {
                                    const a = e.target.value
                                    setZone(a)
                                    setFood('')
                                    setPageSize(48)
                                    if (a) engine.current?.neighborhood(centers[a])
                                    else engine.current?.home()
                                  }}
                                >
                                  <option value="">All Chicago</option>
                                  {areaNames.map((a) => (
                                    <option key={a}>{a}</option>
                                  ))}
                                </select>
                              </label>
                              <div className="venue-filters">
                                {section === 'Food' && (
                                  <select
                                    aria-label="Cuisine"
                                    value={food}
                                    disabled={!ready}
                                    onChange={(e) => {
                                      setFood(e.target.value)
                                      setPageSize(48)
                                    }}
                                  >
                                    <option value="">All cuisines</option>
                                    {foodList.map((x) => (
                                      <option key={x} value={x}>
                                        {display(x)}
                                      </option>
                                    ))}
                                  </select>
                                )}
                                <select
                                  aria-label="Listed features"
                                  value={feature}
                                  disabled={!ready}
                                  onChange={(e) => {
                                    setFeature(e.target.value)
                                    setPageSize(48)
                                  }}
                                >
                                  <option value="">All features</option>
                                  {[...guideOptions[section], 'Wheelchair access'].map((t) => (
                                    <option key={t}>{t}</option>
                                  ))}
                                </select>
                              </div>
                              {(food || feature) && (
                                <button
                                  className="clear-filters"
                                  onClick={() => {
                                    setFood('')
                                    setFeature('')
                                    setPageSize(48)
                                  }}
                                >
                                  Clear filters
                                </button>
                              )}
                              <div className="guide-filters">
                                {sections.map((s) => (
                                  <button
                                    key={s}
                                    aria-pressed={section === s}
                                    onClick={() => {
                                      setSection(s)
                                      setFeature('')
                                      setFood('')
                                      setPageSize(48)
                                    }}
                                  >
                                    {s}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                          {!search && tab === 'Hotels' && stays.controls}
                        </div>
                      )}
                      <div className="rows">{(search ? list.slice(0, pageSize) : list).map(row)}</div>
                      {((search && matches.length > pageSize) ||
                        (browsing && guide.length > pageSize)) && (
                        <button className="next" onClick={() => setPageSize((n) => n + 48)}>
                          Show more places
                        </button>
                      )}
                      {!list.length && (
                        <button className="next" onClick={reset}>
                          Return to walk
                        </button>
                      )}
                    </div>
                    {featured && !noGL && (
                      <footer>
                        {area ? (
                          <>
                            <button className="primary area-expand" onClick={() => setWide(true)}>
                              Explore nearby places
                            </button>
                            <button className="primary area-return" onClick={reset}>
                              <Footprints size={17} /> Back to river walk
                            </button>
                          </>
                        ) : (
                          <button
                            className="primary"
                            onClick={() => {
                              setSettings(false)
                              engine.current?.preview()
                            }}
                          >
                            <Play size={17} fill="currentColor" />
                            Preview walk
                          </button>
                        )}
                      </footer>
                    )}
                  </>
                )}
                {!persist && (
                  <p className="warning">Browser storage unavailable. Saves are temporary.</p>
                )}
              </section>
            ) : (
              <button
                className="reopen panel-bg"
                onClick={() => setClosed(false)}
                aria-label="Open guide"
              >
                {logo()}
                <span>Riverglass</span>
              </button>
            ))}
          <div className="top-right">
            {planButton}
            {!noGL && (
              <button className="location panel-bg" onClick={() => go(0)}>
                <Landmark size={17} />
                Skyline
              </button>
            )}
            <Presets hour={hour} adjust={adjust} />
            <button
              className="icon panel-bg about"
              aria-label="About and controls"
              title="About and controls"
              onClick={() => setInfo(true)}
            >
              <Info size={19} />
            </button>
          </div>
          <aside>
            {settings && (
              <div className="settings panel-bg">
                <h3>Map settings</h3>
                <button aria-pressed={labels} onClick={() => setLabels(!labels)}>
                  Place labels {labels && <Check size={17} />}
                </button>
                <button
                  aria-pressed={high}
                  onClick={() => {
                    engine.current?.quality(!high)
                    setHigh(!high)
                  }}
                >
                  High quality {high && <Check size={17} />}
                </button>
              </div>
            )}
            <button
              className="icon panel-bg"
              title="Map settings"
              aria-label="Map settings"
              aria-expanded={settings}
              onClick={() => setSettings(!settings)}
            >
              <SlidersHorizontal size={19} />
            </button>
            <button
              className="icon panel-bg compass"
              title="Face north"
              aria-label="Face north"
              onClick={() => engine.current?.orient()}
            >
              <span id="north">
                <b>N</b>
                <svg width="17" height="23" viewBox="0 0 18 24">
                  <path fill="#ff554b" d="M9 0 17 19 9 15 1 19z" />
                  <path fill="#182943" d="M1 19 9 15 17 19 9 24z" />
                </svg>
              </span>
            </button>
            <div className="zoom panel-bg">
              <button
                className="icon"
                aria-label="Zoom in"
                title="Zoom in"
                onClick={() => engine.current?.zoom(0.78)}
              >
                <Plus size={21} />
              </button>
              <button
                className="icon"
                aria-label="Zoom out"
                title="Zoom out"
                onClick={() => engine.current?.zoom(1.28)}
              >
                <Minus size={21} />
              </button>
            </div>
            <button className="icon panel-bg" aria-label="Reset view" title="Reset view" onClick={reset}>
              <LocateFixed size={21} />
            </button>
          </aside>
          <div className="hints panel-bg">
            <span>
              <MousePointer2 />
              Drag to pan
            </span>
            <span>
              <Rotate3d />
              Right-drag to orbit
            </span>
            <span>
              <Mouse />
              Scroll to zoom
            </span>
          </div>
        </>
      )}
      <Planner
        library={!!library}
        setLibrary={setLibrary}
        map={{ target, locate, trace, sync: setTripLayer, overview: tripOverview }}
        open={planning && !play}
        minimize={() => {
          if (itinerary) {
            setTarget(undefined)
            engine.current?.focus()
          }
          setPlanning(false)
        }}
        onProgress={setTripLabel}
        browse={(t) => {
          setPlanning(false)
          go(-1)
          changeTab(t)
        }}
      />
      {playback && (
        <section className="player panel-bg" aria-label="Walk preview">
          <div className="playerinfo">
            <img src={pictures[playback.stop]} alt="" />
            <div>
              <small>Stop {playback.stop + 1} of 4</small>
              <h3>{stops[playback.stop].name}</h3>
            </div>
            <button
              className="icon right"
              aria-label="Exit preview"
              onClick={() => engine.current?.exit()}
            >
              <X />
            </button>
          </div>
          <progress value={playback.seconds} max={duration} />
          <div className="playbuttons">
            <button
              className="icon"
              aria-label="Previous stop"
              onClick={() => engine.current?.seek(playback.stop - 1)}
            >
              <SkipBack />
            </button>
            <button
              className="icon mainplay"
              aria-label={
                playback.playing ? 'Pause' : playback.seconds >= duration ? 'Replay' : 'Resume'
              }
              onClick={() => engine.current?.pause()}
            >
              {playback.playing ? <Pause /> : playback.seconds >= duration ? <RotateCcw /> : <Play />}
            </button>
            <button
              className="icon"
              aria-label="Next stop"
              disabled={playback.stop === 3}
              onClick={() => engine.current?.seek(playback.stop + 1)}
            >
              <SkipForward />
            </button>
          </div>
        </section>
      )}
      <div className="credit">
        <a {...external} href={attribution}>
          © OpenStreetMap contributors
        </a>{' '}
        · <button onClick={() => setInfo(true)}>Credits</button>
      </div>
      {info && <Credits close={() => setInfo(false)} />}
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
