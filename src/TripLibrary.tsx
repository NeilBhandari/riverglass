import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronRight,
  Copy,
  Download,
  Ellipsis,
  FileUp,
  FolderOpen,
  Link2,
  MapPin,
  Minus,
  Pencil,
  Plus,
  Printer,
  Share2,
  Trash2,
} from 'lucide-react'
import {
  availableName,
  backup,
  blank,
  currentKey,
  duplicate,
  fileLimit,
  importTrip,
  listTrips,
  persist,
  readTrip,
  removeTrip,
  renamed,
  restorePins,
  type Journey,
} from './trips.ts'
import { readLink, shareTrip } from './sharing.ts'
import { saveError } from './useAutosave.ts'
import { TripPrint } from './TripPrint.tsx'
import { nameOf } from './itinerary.ts'
import './library.css'

type Props = {
  active: Journey
  problem: string
  load: (trip: Journey) => void
  back: () => void
  minimize: () => void
}
type Page = 'list' | 'actions' | 'rename' | 'delete' | 'share' | 'import'
const describe = (item: Journey) => {
  const { days: n, start } = item.plan?.profile ?? item.profile
  return [
    n ? n + (n === 1 ? ' day' : ' days') : 'Dates open',
    item.plan ? 'Day ' + item.day : 'In progress',
    start && start !== 'Flexible' ? start : undefined,
  ]
    .filter(Boolean)
    .join(' · ')
}
function download(item: Journey) {
  const url = URL.createObjectURL(new Blob([backup(item)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = (item.title.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 64) || 'Chicago') + '.riverglass.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
function initial() {
  try {
    if (location.hash.startsWith('#trip=')) return { incoming: readLink(location.hash) }
  } catch (e) {
    return { message: (e as Error).message }
  }
  return {}
}
function shelf() {
  try {
    return listTrips(localStorage)
  } catch {
    return { items: [], unavailable: 1 }
  }
}
function routeNames(j: Journey) {
  const pins = new Map(j.pins?.map((p) => [p.id, p.name || p.address || 'Map pin']))
  return j.plan
    ? Object.entries(j.plan.days)
        .filter(([, d]) => d.stops.length)
        .map(([n, d]) => (
          <li key={n}>
            <b>Day {n}</b> {d.stops.map((s) => (s.id && pins.get(s.id)) || nameOf(s)).join(' · ')}
          </li>
        ))
    : null
}
export function TripLibrary({ active, problem, load, back, minimize }: Props) {
  const [start] = useState(initial)
  const [page, setPage] = useState<Page>(start.incoming ? 'import' : 'list')
  const [item, setItem] = useState<Journey>(start.incoming ?? active)
  const [title, setTitle] = useState('')
  const [library, setLibrary] = useState(shelf)
  const [message, setMessage] = useState(start.message ?? '')
  const file = useRef<HTMLInputElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const [manual, setManual] = useState(false)
  const usable = !!active.plan || Object.keys(active.profile).length > 0
  const entries = usable ? [active, ...library.items.filter((x) => x.id !== active.id)] : library.items
  const share = useMemo(
    () => (page === 'share' && item.plan ? shareTrip(item.plan, location.href) : undefined),
    [page, item],
  )
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)
  useEffect(() => {
    const refresh = () => setLibrary(shelf())
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [])
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0
  }, [page])
  function go(next: Page, entry = item) {
    if (next === 'actions') restorePins(entry)
    setItem(entry)
    setTitle(entry.title)
    setPage(next)
    setManual(false)
    setMessage('')
  }
  function leave() {
    if (page === 'list' || (page === 'import' && start.incoming === item)) back()
    else go(page === 'actions' || page === 'import' ? 'list' : 'actions')
  }
  function run(action: () => void) {
    setMessage('')
    try {
      action()
    } catch (e) {
      setMessage(
        e instanceof DOMException ? saveError(e) : e instanceof Error ? e.message : saveError(e),
      )
    }
  }
  function choose(entry: Journey) {
    run(() => {
      if (entry.id === active.id) {
        back()
        return
      }
      if (problem)
        throw Error(
          'Export your unsaved trip before switching. Resolve the save issue or clear the working copy.',
        )
      const selected = entry.updated ? readTrip(localStorage, entry.id) : entry
      localStorage.setItem(currentKey, selected.updated ? selected.id : '')
      restorePins(selected)
      load(selected)
    })
  }
  function add(entry: Journey) {
    run(() => {
      const copyingCurrent = page === 'actions' && item.id === active.id
      const activate = !problem || copyingCurrent
      const next = persist(localStorage, renamed(entry, availableName(entry.title, entries)), activate)
      restorePins(next)
      if (activate) load(next)
      else {
        setLibrary(shelf())
        go('list')
        setMessage('Copy saved. Your unsaved edits are still open.')
      }
    })
  }
  async function read(file: File) {
    try {
      if (file.size > fileLimit) throw Error('Choose a trip file smaller than 5 MB.')
      const incoming = importTrip(await file.text())
      go('import', renamed(incoming, availableName(incoming.title, entries)))
    } catch (e) {
      setMessage((e as Error).message)
    }
  }
  function copy(url: string) {
    navigator.clipboard?.writeText(url).then(
      () => setMessage('Link copied. Anyone with it can open a copy.'),
      () => setManual(true),
    )
    if (!navigator.clipboard) setManual(true)
  }
  const head = {
    list: 'My trips',
    actions: 'Trip options',
    rename: 'Rename trip',
    delete: 'Delete trip?',
    share: 'Share itinerary',
    import: start.incoming === item ? 'Shared itinerary' : 'Import trip',
  }[page]
  return (
    <section className="planner panel-bg library" aria-label="My trips">
      <header className="lib-head">
        <button
          className="icon"
          aria-label={page === 'list' ? 'Back to planner' : 'Go back'}
          onClick={leave}
        >
          <ArrowLeft size={19} />
        </button>
        <div>
          <h2>{head}</h2>
          <small>
            {page === 'list'
              ? problem
                ? 'On this device · Unsaved'
                : 'On this device · Autosave on'
              : 'Riverglass · Chicago'}
          </small>
        </div>
        <button className="icon" aria-label="Minimize planner" onClick={minimize}>
          <Minus size={18} />
        </button>
      </header>
      <div className="lib-scroll" ref={scroll}>
        {problem && <p role="alert">{problem}</p>}
        {page === 'list' ? (
          <>
            <div className="lib-tools">
              <button
                className="lib-primary"
                onClick={() => choose(renamed(blank(), availableName('My Chicago trip', entries)))}
              >
                <Plus size={17} />
                New trip
              </button>
              <button onClick={() => file.current?.click()}>
                <FileUp size={16} />
                Import trip
              </button>
              <input
                ref={file}
                hidden
                aria-label="Trip file"
                type="file"
                accept=".json,application/json"
                onChange={(e) => {
                  const selected = e.currentTarget.files?.[0]
                  e.currentTarget.value = ''
                  if (selected) void read(selected)
                }}
              />
            </div>
            {library.unavailable > 0 && (
              <p role="alert">
                Some saved data is unavailable in this browser or map edition. It hasn’t been
                overwritten.
              </p>
            )}
            {!entries.length && (
              <div className="lib-empty">
                <FolderOpen size={32} />
                <h3>Where to in Chicago?</h3>
                <p>Start a trip or import a Riverglass file. Your plans will appear here.</p>
              </div>
            )}
            {entries.map((entry, index) => (
              <div key={entry.id} className="lib-card" data-current={entry.id === active.id}>
                <button
                  className="lib-open"
                  aria-label={'Open ' + entry.title}
                  onClick={() => choose(entry)}
                >
                  <span className="lib-mark" data-tone={index % 3}>
                    {entry.plan ? <CalendarDays size={20} /> : <Pencil size={18} />}
                  </span>
                  <span>
                    {entry.id === active.id && (
                      <small>
                        <Check size={12} />
                        Current trip
                      </small>
                    )}
                    <b>{entry.title}</b>
                    <small>{describe(entry)}</small>
                  </span>
                </button>
                <button
                  className="icon"
                  aria-label={'Options for ' + entry.title}
                  title="Trip options"
                  onClick={() => go('actions', entry)}
                >
                  <Ellipsis size={20} />
                </button>
              </div>
            ))}
            <p className="lib-fine">
              Trips stay in this browser. Export a backup before clearing site data or changing devices.
            </p>
          </>
        ) : (
          <>
            <div className="lib-summary">
              <MapPin size={18} />
              <div>
                <b>{item.title}</b>
                <small>{describe(item)}</small>
              </div>
            </div>
            {page === 'actions' && (
              <>
                <div className="lib-options">
                  <button onClick={() => choose(item)}>
                    <ArrowUpRight />
                    Open trip
                  </button>
                  <button onClick={() => go('rename')}>
                    <Pencil />
                    Rename
                  </button>
                  <button
                    onClick={() =>
                      add(duplicate(item, availableName(item.title.slice(0, 112) + ' (copy)', entries)))
                    }
                  >
                    <Copy />
                    Duplicate
                  </button>
                  {item.plan && (
                    <button onClick={() => go('share')}>
                      <Share2 />
                      Share itinerary
                      <ChevronRight />
                    </button>
                  )}
                  <button onClick={() => run(() => download(item))}>
                    <Download />
                    Export backup
                  </button>
                  {item.plan && (
                    <button onClick={() => window.print()}>
                      <Printer />
                      Print or save PDF
                    </button>
                  )}
                  <button className="lib-danger" onClick={() => go('delete')}>
                    <Trash2 />
                    Delete trip
                  </button>
                </div>
                <p className="lib-fine">
                  Backups include private details, notes and costs. Use Share itinerary for a limited
                  copy.
                </p>
                {item.plan && <TripPrint plan={item.plan} />}
              </>
            )}
            {page === 'rename' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  run(() => {
                    const isCurrent = item.id === active.id
                    const saved = persist(localStorage, renamed(item, title.trim()), isCurrent)
                    if (isCurrent) load(saved)
                    else {
                      setLibrary(shelf())
                      go('list')
                    }
                  })
                }}
              >
                <label>
                  Trip name
                  <input
                    autoFocus
                    maxLength={120}
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </label>
                <button className="lib-primary">Save name</button>
              </form>
            )}
            {page === 'delete' && (
              <>
                <p>This removes the trip from this browser. Your other trips will stay here.</p>
                <div className="lib-tools">
                  <button onClick={leave}>Cancel</button>
                  <button
                    className="lib-danger"
                    onClick={() =>
                      run(() => {
                        removeTrip(localStorage, item)
                        if (item.id === active.id) load(blank())
                        else {
                          setLibrary(shelf())
                          go('list')
                        }
                      })
                    }
                  >
                    Confirm delete
                  </button>
                </div>
              </>
            )}
            {page === 'import' && (
              <>
                <p>Review this trip and save it as a new copy. Existing trips won’t change.</p>
                <button className="lib-primary" onClick={() => add(item)}>
                  <Plus size={16} />
                  Save as new trip
                </button>
                <ul>{routeNames(item)}</ul>
              </>
            )}
            {page === 'share' &&
              (share ? (
                <>
                  <p>
                    Share the day order, listed stops, visit lengths and travel modes. Anyone with a copy
                    can see these places.
                  </p>
                  <p>
                    Dates, hotels, budgets, notes and custom stops stay private.
                    {share.omitted > 0 ? ' Omitted stops · ' + share.omitted : ''}
                  </p>
                  {share.url ? (
                    <>
                      <button className="lib-primary" onClick={() => copy(share.url)}>
                        <Link2 size={16} />
                        Copy link
                      </button>
                      {local && (
                        <p className="lib-fine">
                          This preview link only works on this computer. Send a share file to another
                          device.
                        </p>
                      )}
                      {manual && (
                        <label>
                          Copy this link
                          <input readOnly value={share.url} onFocus={(e) => e.target.select()} />
                        </label>
                      )}
                    </>
                  ) : (
                    <p>
                      Links require a hosted page and a short itinerary. Use a share file for this trip.
                    </p>
                  )}
                  <button className="lib-file" onClick={() => run(() => download(share.item))}>
                    <Download size={16} />
                    Download share file
                  </button>
                  <ul>{routeNames(share.item)}</ul>
                </>
              ) : (
                <p>Add a public attraction or station from the guide before sharing.</p>
              ))}
          </>
        )}
      </div>
      {message && (
        <p role="status" className="lib-status">
          {message}
        </p>
      )}
    </section>
  )
}
