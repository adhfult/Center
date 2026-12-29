import { useState, useEffect, useRef, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Search,
  Bell,
  Moon,
  Sun,
  Settings,
  PanelLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  ArrowRight,
  Menu,
  X,
  CircleCheck,
  Database,
} from 'lucide-react'
import {
  AppContext,
  Modal,
  Page,
  pages,
  Workspace,
  useCenter,
  latest,
  title,
  api,
  Mark,
  Empty,
  Overlay,
  ErrorBox,
  Status,
  status,
} from './core'
import { Overview, Analytics, agents, activeTasks, RowButton } from './overview'
import { Board, Approvals, Create, TaskAction, TaskDetail } from './tasks'
import { Skills, Evidence, Handoffs, PackEditor, RouteEditor, ProofForm } from './library'
import './style.css'

function Logo() {
  return (
    <span className="brand">
      <svg width="35" height="35" viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <rect width="36" height="36" rx="10" fill="#345ff4" />
        <path
          d="M27 12.6 18 7.4 8.8 12.7v10.6l9.2 5.3 9-5.2"
          stroke="white"
          strokeWidth="3.35"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <path fill="white" d="m18 13 4.5 2.5v5L18 23l-4.5-2.5v-5z" />
      </svg>
      Center
    </span>
  )
}
function LocalSettings() {
  const { theme, toggle, data, open } = useCenter()
  return (
    <Overlay name="Workspace settings">
      <div className="dialogbody">
        <h3>{data.demo ? 'Demo workspace' : 'Local workspace'}</h3>
        <p>
          {data.demo
            ? 'Synthetic tasks live in an isolated directory and disappear when the demo server stops. Start the server without --demo to work in your local store.'
            : 'Changes are stored on this device in the selected Center directory. Back up the entire folder, including the envelope ledger and template defaults.'}
        </p>
        <div className="line">
          <Database size={17} />
          {title(data.backend)} CLI · Local only
        </div>
        <p className="muted">
          Agents are skill assignments. Center records proposals, decisions and costs. It never runs a
          tool or pays a provider.
        </p>
        <div className="between">
          <h3>Appearance</h3>
          <button onClick={toggle}>
            {theme === 'dark' ? <Sun /> : <Moon />}Use {theme === 'dark' ? 'light' : 'dark'} mode
          </button>
        </div>
        <button onClick={() => open({ kind: 'routes' })}>
          Configure model routes <ArrowRight />
        </button>
        <small>Ctrl / ⌘ K · Search &nbsp; · &nbsp; Esc · Close dialog</small>
      </div>
    </Overlay>
  )
}
function Finder() {
  const { go, open, data } = useCenter()
  const [q, query] = useState('')
  const matches = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase())
  const tasks = data.tasks.filter((t) =>
    matches(t.spec.id + ' ' + t.spec.goal + ' ' + t.skills.map((p) => p.name).join(' ')),
  )
  const names = (Object.keys(pages) as Page[]).filter(matches)
  return (
    <Overlay name="Search workspace">
      <div className="dialogbody">
        <div className="searchfield">
          <Search />
          <input
            autoFocus
            placeholder="Find a task, skill or page…"
            aria-label="Search workspace"
            value={q}
            onChange={(e) => query(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                if (names.length) go(names[0])
                else if (tasks.length) open({ kind: 'task', task: tasks[0] })
              }
            }}
          />
        </div>
        {names.map((name) => {
          const Icon = pages[name]
          return (
            <button key={name} className="plain result" onClick={() => go(name)}>
              <Icon />
              {name}
              <ArrowRight />
            </button>
          )
        })}
        {tasks.slice(0, 20).map((t) => (
          <button
            className="plain result"
            key={t.spec.id}
            onClick={() => open({ kind: 'task', task: t })}
          >
            <Mark name={t.skills[0].name} size={28} />
            {t.spec.goal}
            <Status value={status(t)} />
          </button>
        ))}
        {!(tasks.length + names.length) && (
          <Empty heading="No matches" detail="Try a different task ID, skill or page name." />
        )}
      </div>
    </Overlay>
  )
}
function OtherModal({ m }: { m: Modal }) {
  const { data, open, go } = useCenter()
  const rows = data.inbox.rows.filter((r) => ['approval', 'settlement', 'incident'].includes(r.need))
  if (m.kind === 'alerts')
    return (
      <Overlay name="Needs attention">
        <div className="dialogbody">
          {data.inbox.incomplete && (
            <ErrorBox error="Incomplete workspace. Some requests may be missing." />
          )}
          {data.inbox.rows
            .filter((r) => r.need === 'failed')
            .map((r) => (
              <button key={r.task} onClick={() => go('Evidence', r.task)}>
                Check failed · {r.task} <ArrowRight />
              </button>
            ))}
          {rows.length
            ? rows.map((r) => <RowButton key={r.task + ':' + r.event} row={r} />)
            : !data.inbox.incomplete &&
              !data.inbox.rows.some((r) => r.need === 'failed') && (
                <Empty
                  heading="You're up to date"
                  detail="Pending decisions and reserved funds will appear here."
                />
              )}
          <button onClick={() => go('Approvals')}>
            Open approvals <ArrowRight />
          </button>
        </div>
      </Overlay>
    )
  const tasks = activeTasks(data.tasks)
  return (
    <Overlay name="Active agents">
      <div className="dialogbody">
        <p>
          Each agent represents a skill assigned to open tasks. There are no running model processes.
        </p>
        {agents(tasks).map((name) => (
          <details key={name} open>
            <summary>{title(name)}</summary>
            {tasks
              .filter((t) => t.skills.some((p) => p.name === name))
              .map((t) => (
                <button
                  className="plain result"
                  key={t.spec.id}
                  onClick={() => open({ kind: 'task', task: t })}
                >
                  <Mark name={name} />
                  {t.spec.goal}
                  <ChevronRight />
                </button>
              ))}
          </details>
        ))}
        {!tasks.length && (
          <Empty heading="No active assignments" detail="Select a skill when you create a task." />
        )}
      </div>
    </Overlay>
  )
}
function Dialogs({ m }: { m: Modal }) {
  switch (m.kind) {
    case 'settings':
      return <LocalSettings />
    case 'agents':
    case 'alerts':
      return <OtherModal m={m} />
    case 'search':
      return <Finder />
    case 'task':
      return <TaskDetail t={m.task!} />
    case 'create':
      return <Create pack={m.pack} />
    case 'pack':
      return <PackEditor p={m.pack} />
    case 'routes':
      return <RouteEditor />
    case 'proof':
      return <ProofForm t={m.task!} />
    default:
      return <TaskAction m={m} />
  }
}
const slugs = Object.fromEntries(
  Object.keys(pages).map((p) => [p, p.toLowerCase().replaceAll(' ', '-')]),
)
function currentPage() {
  return (
    (Object.keys(pages) as Page[]).find((p) => '#' + slugs[p] === location.hash.split('/')[0]) ||
    'Overview'
  )
}
const subtitles: Record<Page, string> = {
  Overview: '',
  'Task board': 'Track work from intake to outcome.',
  Approvals: 'Review permissions, spending limits and open reservations.',
  'Skill library': 'Manage reusable skills and model routes.',
  Evidence: 'Inspect sources, revisions and acceptance checks.',
  Analytics: 'Track spend, performance and returns.',
  Handoffs: 'Review the three files before exporting a packet.',
}
function initialTheme() {
  try {
    return localStorage.getItem('center-theme') === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}
document.documentElement.dataset.theme = initialTheme()

function App() {
  const [page, setPage] = useState<Page>(currentPage)
  const [data, setData] = useState<Workspace>(),
    [err, error] = useState(''),
    [busy, loading] = useState(false)
  const [mobile, mob] = useState(false),
    [compact, collapse] = useState(false)
  const [theme, mode] = useState(initialTheme)
  const [modal, show] = useState<Modal | null>(null),
    [message, notice] = useState(''),
    [selected, setSelected] = useState('')
  const [clock, tick] = useState(Date.now())
  const sequence = useRef(0)
  const refresh = useCallback(async (silent = false) => {
    const n = ++sequence.current
    if (!silent) loading(true)
    try {
      const v = await api<Workspace>({ op: 'state' })
      if (n !== sequence.current) return
      v.tasks.sort((a, b) => latest(b) - latest(a))
      setData(v)
      setSelected((id) => (v.tasks.some((t) => t.spec.id === id) ? id : v.tasks[0]?.spec.id || ''))
      error('')
    } catch (e) {
      if (n === sequence.current) error((e as Error).message)
    } finally {
      if (n === sequence.current) loading(false)
    }
  }, [])
  useEffect(() => {
    refresh()
    const check = () => {
      if (!document.hidden && !document.querySelector('dialog[open]')) {
        tick(Date.now())
        refresh(true)
      }
    }
    const timer = setInterval(check, 30000)
    const hash = () => {
      setPage(currentPage())
      show(null)
      mob(false)
      window.scrollTo(0, 0)
    }
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!document.querySelector('dialog[open]')) show({ kind: 'search' })
      }
      if (e.key === 'Escape') mob(false)
    }
    window.addEventListener('hashchange', hash)
    window.addEventListener('keydown', key)
    window.addEventListener('focus', check)
    return () => {
      clearInterval(timer)
      window.removeEventListener('hashchange', hash)
      window.removeEventListener('keydown', key)
      window.removeEventListener('focus', check)
    }
  }, [refresh])
  useEffect(() => {
    if (message) {
      const id = setTimeout(() => notice(''), 4200)
      return () => clearTimeout(id)
    }
  }, [message])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem('center-theme', theme)
    } catch {
      // Storage can be disabled. Keep this tab usable.
    }
  }, [theme])
  useEffect(() => {
    document.title = page + ' · Center'
  }, [page])
  useEffect(() => {
    if (!mobile) return
    const trigger = document.querySelector<HTMLButtonElement>('[aria-label="Open menu"]')
    document.querySelector<HTMLButtonElement>('[aria-label="Close menu"]')?.focus()
    const wide = matchMedia('(min-width:961px)')
    const reset = () => {
      if (wide.matches) mob(false)
    }
    wide.addEventListener('change', reset)
    return () => {
      wide.removeEventListener('change', reset)
      trigger?.focus()
    }
  }, [mobile])
  const toggle = () => mode(theme === 'light' ? 'dark' : 'light')
  function open(m: Modal) {
    show(m)
    mob(false)
  }
  function go(p: Page, id?: string) {
    if (id) setSelected(id)
    setPage(p)
    location.hash = slugs[p]
    show(null)
    mob(false)
    window.scrollTo(0, 0)
  }
  async function commit(body: object, note: string) {
    const result = await api<{ code?: number; text?: string }>(body)
    const msg =
      result.code === 2
        ? 'Request sent to the approval inbox'
        : result.code === 3
          ? 'Denied by policy. The refusal is in the task log.'
          : note
    show(null)
    notice(msg)
    await refresh()
    if ('op' in body && body.op === 'new') go('Task board')
  }
  const count = data?.inbox.rows.filter((r) => r.need === 'approval').length || 0
  const alerts =
    data?.inbox.incomplete ||
    data?.inbox.rows.some((r) => ['approval', 'incident', 'settlement', 'failed'].includes(r.need))
  const task = data?.tasks.find((t) => t.spec.id === selected) || data?.tasks[0]
  const create = () =>
    open(
      page === 'Skill library'
        ? { kind: 'pack' }
        : page === 'Evidence' && task
          ? { kind: 'proof', task }
          : { kind: 'create' },
    )
  const button =
    page === 'Skill library' ? 'New skill' : page === 'Evidence' && task ? 'Add evidence' : 'New task'
  const nav = (names: Page[]) =>
    names.map((name) => {
      const Icon = pages[name]
      return (
        <a
          key={name}
          title={name}
          aria-label={name}
          aria-current={page === name ? 'page' : undefined}
          href={'#' + slugs[name]}
          onClick={() => mob(false)}
        >
          <Icon />
          <span>{name}</span>
          {name === 'Approvals' && !!count && <b>{count}</b>}
        </a>
      )
    })
  return (
    <div className={'app' + (mobile ? ' menuOpen' : '') + (compact ? ' compactNav' : '')}>
      {mobile && <div className="scrim" onClick={() => mob(false)} />}
      <aside>
        <div className="brandarea">
          <Logo />
          <button aria-label="Close menu" className="icon narrow" onClick={() => mob(false)}>
            <X />
          </button>
        </div>
        <nav aria-label="Workspace">
          <small>Workspace</small>
          {nav(['Overview', 'Task board', 'Approvals'])}
          <small>Resources</small>
          {nav(['Skill library', 'Evidence', 'Analytics', 'Handoffs'])}
        </nav>
        <div className="sidebottom">
          <button title="Settings" className="plain" onClick={() => open({ kind: 'settings' })}>
            <Settings />
            <span>Settings</span>
          </button>
          <button
            className="engine plain"
            title="Backend status"
            onClick={() => open({ kind: 'settings' })}
          >
            <div className="engineIcon">
              <Database size={17} />
            </div>
            <span>
              <strong>{data ? title(data.backend) : 'Local'} backend</strong>
              <small>
                <i />
                {err ? 'Check connection' : data ? 'Connected' : 'Connecting'}
              </small>
            </span>
          </button>
        </div>
      </aside>
      <div className="workspace" inert={mobile}>
        <header className="topbar">
          <button className="icon narrow" aria-label="Open menu" onClick={() => mob(true)}>
            <Menu />
          </button>
          <button
            aria-label="Toggle sidebar"
            className="icon wideOnly"
            onClick={() => collapse(!compact)}
          >
            <PanelLeft />
          </button>
          <span className="vert" />
          <button className="plain location" disabled={!data} onClick={() => open({ kind: 'settings' })}>
            <span>{data?.demo ? 'Demo workspace' : 'Local workspace'}</span>
            <ChevronRight size={15} />
            <strong>{page}</strong>
          </button>
          <div className="spacer" />
          <button
            disabled={!data}
            className="find"
            aria-label="Search"
            onClick={() => open({ kind: 'search' })}
          >
            <Search />
            <span>Search workspace</span>
            <kbd>⌘ K</kbd>
          </button>
          <button
            aria-label={'Switch to ' + (theme === 'dark' ? 'light' : 'dark') + ' mode'}
            title="Toggle appearance"
            className="icon"
            onClick={toggle}
          >
            {theme === 'light' ? <Moon /> : <Sun />}
          </button>
          <button
            disabled={!data}
            className="icon bell"
            aria-label="Notifications"
            onClick={() => open({ kind: 'alerts' })}
          >
            <Bell />
            {alerts && <i />}
          </button>
          <span className="vert" />
          <button
            className="avatar"
            aria-label="Operator settings"
            disabled={!data}
            onClick={() => open({ kind: 'settings' })}
          >
            LO
          </button>
        </header>
        {data ? (
          <AppContext.Provider
            value={{
              data,
              open,
              close: () => show(null),
              go,
              commit,
              refresh,
              notice,
              theme,
              toggle,
              selected,
              setSelected,
            }}
          >
            <main key={page}>
              <div className="heading">
                <div>
                  <h1>{page}</h1>
                  <p>
                    {subtitles[page] ||
                      new Date(clock).toLocaleDateString('en-US', {
                        weekday: 'long',
                        month: 'long',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                  </p>
                </div>
                <div className="actions">
                  <button
                    className="refresh"
                    aria-label="Refresh workspace"
                    onClick={() => refresh()}
                    disabled={busy}
                  >
                    <RefreshCw className={busy ? 'spin' : ''} /> <span>Refresh</span>
                  </button>
                  {!['Handoffs', 'Analytics', 'Approvals'].includes(page) && (
                    <button className="primary" onClick={create}>
                      <Plus />
                      {button}
                    </button>
                  )}
                </div>
              </div>
              <ErrorBox error={err} />
              {data.inbox.incomplete && (
                <ErrorBox
                  error={
                    'Incomplete workspace. Run center doctor and refresh. Invalid tasks: ' +
                    data.inbox.errors.join(', ')
                  }
                />
              )}
              {page === 'Overview' ? (
                <Overview />
              ) : page === 'Task board' ? (
                <Board />
              ) : page === 'Approvals' ? (
                <Approvals />
              ) : page === 'Skill library' ? (
                <Skills />
              ) : page === 'Analytics' ? (
                <Analytics />
              ) : task ? (
                page === 'Evidence' ? (
                  <Evidence key={task.spec.id} t={task} />
                ) : (
                  <Handoffs key={task.spec.id} t={task} />
                )
              ) : (
                <Empty
                  heading="No tasks yet"
                  detail="Create a task to collect evidence and prepare handoffs."
                  action="New task"
                  onClick={create}
                />
              )}
            </main>
            {modal && <Dialogs m={modal} key={modal.kind} />}
            {message && (
              <div className="toast" role="status">
                <CircleCheck size={17} />
                {message}
                <button className="icon" onClick={() => notice('')} aria-label="Dismiss">
                  <X />
                </button>
              </div>
            )}
          </AppContext.Provider>
        ) : (
          <main>
            {err ? (
              <>
                <ErrorBox error={err} />
                <button onClick={() => refresh()}>Try again</button>
              </>
            ) : (
              <div className="skeleton" aria-label="Loading workspace" />
            )}
          </main>
        )}
      </div>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
