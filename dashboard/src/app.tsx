import { memo, useLayoutEffect, useState, useEffect, useRef, useCallback, useMemo } from 'react'
import type { Snapshot } from './refresh'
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
  Laptop,
  UserRound,
} from 'lucide-react'
import {
  AppContext,
  RefreshClock,
  displayNames,
  TaskSelect,
  Modal,
  Page,
  pages,
  Workspace,
  useCenter,
  useTaskDetail,
  catalog,
  latest,
  title,
  api,
  Mark,
  Empty,
  Overlay,
  DialogShell,
  ErrorBox,
  Status,
  status,
  describe,
  date,
} from './core'
import {
  Overview,
  Analytics,
  agents,
  activeTasks,
  missingChecks,
  checkProblems,
  RowButton,
} from './overview'
import { Board, TaskDetail } from './tasks'
import { Create } from './Intake'
import { Approvals, TaskAction } from './Approvals'
import { Skills, PackEditor, RouteEditor } from './library'
import { Evidence, ProofForm } from './Evidence'
import { Handoffs } from './Handoffs'
import './style.css'
import './workspace.css'
import { Today, Projects, Cohorts } from './Operations'
import { Simulation } from './Simulation'
import { Knowledge } from './Knowledge'
import { BudgetPlanner } from './BudgetPlanner'
import { Lab } from './Lab'
import { Guide, SearchHistory } from './Guide'
import { Recovery } from './Recovery'
import { PlanAlerts, plans } from './Planning'
import { Inspector } from './WorkspaceTools'
import { Clock3, ListChecks } from 'lucide-react'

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
function LocalSettings({ blocked }: { blocked: boolean }) {
  const { theme, toggle, data, open } = useCenter()
  return (
    <Overlay name="Workspace settings">
      <div className="dialogbody">
        <h3>{data.demo ? 'Demo workspace' : 'Local workspace'}</h3>
        <p>
          {data.demo
            ? 'These are practice tasks. Changes disappear when you stop the demo. Open a local workspace to keep your work.'
            : 'Your work stays on this device. Back up the entire workspace folder, including hidden files, to keep shared budgets, skills and model choices together.'}
        </p>
        <p>
          Center records requests, decisions and costs. Approving a request never runs a tool or
          pays anyone.
        </p>
        <details>
          <summary>Privacy and technical details</summary>
          <p>
            Use Center on a trusted device. Other programs on this computer can view your work and
            make decisions. Keep this window and its local address private.
          </p>
          <small>Local engine · {title(data.backend)}</small>
        </details>
        <div className="between">
          <h3>Appearance</h3>
          <button onClick={toggle}>
            {theme === 'dark' ? <Sun /> : <Moon />}Use {theme === 'dark' ? 'light' : 'dark'} mode
          </button>
        </div>
        <button disabled={blocked} onClick={() => open({ kind: 'routes' })}>
          Choose models for new tasks <ArrowRight />
        </button>
        <Recovery />
        <small>Ctrl / ⌘ K · Search &nbsp; · &nbsp; Esc · Close dialog</small>
      </div>
    </Overlay>
  )
}
function Finder() {
  const { go, open, data, taskName, skillName } = useCenter()
  const [q, query] = useState('')
  const matches = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase())
  const tasks = data.tasks.filter((t) =>
    matches(t.spec.id + ' ' + t.spec.goal + ' ' + t.skills.map((p) => p.name).join(' ')),
  )
  const skills = catalog(data).filter((p) => matches(p.name + ' ' + p.purpose))
  const names = (Object.keys(pages) as Page[]).filter(matches)
  const commands: [string, () => void][] = [
    ['Create a task or reuse a workflow', () => open({ kind: 'create' })],
    ['Open task guide', () => open({ kind: 'guide' })],
    ['Read daily briefing', () => go('Today')],
    ['Check backups and recovery', () => open({ kind: 'settings' })],
    ['Compare agent performance', () => go('Analytics')],
    ['Review approval requests', () => go('Approvals')],
    ['Compare models on examples', () => go('Experiments')],
    ['Open project lessons', () => go('Knowledge')],
  ]
  const actions = commands.filter(([name]) => matches(name))
  const count = names.length + tasks.length + skills.length + actions.length
  const shown =
    actions.length + names.length + Math.min(20, tasks.length) + Math.min(20, skills.length)
  return (
    <Overlay name="Search workspace">
      <div className="dialogbody">
        <div className="searchfield">
          <Search />
          <input
            autoFocus
            placeholder="Find a task, skill, command or page…"
            aria-label="Search workspace"
            value={q}
            onChange={(e) => query(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                if (actions.length) actions[0][1]()
                else if (names.length) go(names[0])
                else if (tasks.length) open({ kind: 'task', task: tasks[0] })
                else if (skills.length) open({ kind: 'pack', pack: skills[0] })
              }
            }}
          />
        </div>
        <small role="status" aria-atomic="true">
          {q.trim() &&
            (count
              ? (shown < count ? 'Showing ' + shown + ' of ' : '') +
                count +
                (count === 1 ? ' match' : ' matches') +
                ' in tasks, skills, commands and pages'
              : 'No matches in tasks, skills, commands or pages. Try searching history.')}
        </small>
        <SearchHistory query={q.trim()} key={q.trim()} />
        {actions.map(([name, run]) => (
          <button key={name} className="plain result" onClick={run}>
            <ArrowRight />
            {name}
          </button>
        ))}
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
            {taskName(t)}
            <Status value={status(t)} />
          </button>
        ))}
        {skills.slice(0, 20).map((p) => (
          <button
            key={'skill-' + p.name}
            className="plain result"
            onClick={() => open({ kind: 'pack', pack: p })}
          >
            <Mark name={p.name} size={28} />
            {skillName(p.name)} <small>Skill</small>
          </button>
        ))}
      </div>
    </Overlay>
  )
}
function OtherModal({ m }: { m: Modal }) {
  const { data, open, go, taskName, skillName } = useCenter()
  const findPlan = plans(data)
  const planningIssues = activeTasks(data.tasks).some(
    (t) => findPlan(t.spec.id).date || findPlan(t.spec.id).waiting.length,
  )
  const rows = data.inbox.rows.filter((r) =>
    ['approval', 'settlement', 'incident'].includes(r.need),
  )
  if (m.kind === 'alerts')
    return (
      <Overlay name="Needs attention">
        <div className="dialogbody">
          <PlanAlerts />
          {data.inbox.incomplete && (
            <ErrorBox error="Incomplete workspace. Some requests may be missing." />
          )}
          {Array.from(new Set([...checkProblems(data.tasks), ...missingChecks(data.tasks)])).map(
            (t) => (
              <button key={t.spec.id} onClick={() => go('Evidence', t.spec.id)}>
                Review checks · {taskName(t)} <ArrowRight />
              </button>
            ),
          )}
          {rows.length
            ? rows.map((r) => <RowButton key={r.task + ':' + r.event} row={r} />)
            : !planningIssues &&
              !data.inbox.incomplete &&
              !checkProblems(data.tasks).length &&
              !missingChecks(data.tasks).length && (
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
    <Overlay name="Assigned skills">
      <div className="dialogbody">
        <p>Choose a task to see how it uses each skill.</p>
        {agents(tasks).map((name) => (
          <details key={name} open>
            <summary>{skillName(name)}</summary>
            {tasks
              .filter((t) => t.skills.some((p) => p.name === name))
              .map((t) => (
                <button
                  className="plain result"
                  key={t.spec.id}
                  onClick={() => open({ kind: 'task', task: t })}
                >
                  <Mark name={name} />
                  {taskName(t)}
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
function Dialogs({ m, blocked }: { m: Modal; blocked: boolean }) {
  const { task, error } = useTaskDetail(m.task)
  if (m.task && !task)
    return (
      <Overlay name={error ? 'Couldn’t open this task' : 'Opening task'}>
        <div className="dialogbody">
          {error ? (
            <ErrorBox error={error} />
          ) : (
            <div className="skeleton" aria-label="Loading task" />
          )}
        </div>
      </Overlay>
    )
  if (task) m = { ...m, task }

  switch (m.kind) {
    case 'record': {
      const e = task?.history[Number(m.action) - 1]
      return (
        <Overlay name="History record">
          <div className="dialogbody">
            {task && e ? (
              <>
                <strong>{task.spec.goal}</strong>
                <small>
                  Event #{m.action} · {date(e.unix_seconds)}
                </small>
                <p>{describe(e.action)}</p>
                <details>
                  <summary>View saved data</summary>
                  <pre>{JSON.stringify(e, null, 2)}</pre>
                </details>
              </>
            ) : (
              <ErrorBox error="Record unavailable. Refresh your workspace." />
            )}
          </div>
        </Overlay>
      )
    }
    case 'guide':
      return <Guide />
    case 'settings':
      return <LocalSettings blocked={blocked} />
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
      return <ProofForm t={m.task!} check={m.check} />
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
  Today: 'Decisions, deadlines and work that needs a second look.',
  Projects: 'Follow milestones, dependencies and the evidence behind delivery.',
  Budgets: 'Compare estimates and set shared spending limits.',
  Knowledge: 'Keep project facts with the sources you reviewed.',
  Experiments: 'Compare recorded answers and review results without seeing model names.',
  Simulation: 'Explore changes without updating your tasks.',
  'Task board': 'Find work that needs a decision or is ready to close.',
  Approvals: 'Decide what to allow and confirm final costs.',
  'Skill library': 'Choose tools, permissions and checks for new tasks.',
  Evidence: 'See what was checked and what changed.',
  Analytics: 'Track spend, performance and returns.',
  Handoffs: 'Choose what to share and review each file before downloading.',
}
function initialTheme() {
  try {
    return localStorage.getItem('center-theme') === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}
document.documentElement.dataset.theme = initialTheme()
// Route changes focus the heading. A later browser scroll restore could
// leave that keyboard focus outside the viewport after Back or Forward.
window.history.scrollRestoration = 'manual'

function focusHeading() {
  // Avoid a synchronous scroll-position read after changing route layout.
  window.scrollTo(0, 0)
  document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true })
}

// Keep at most the two read-only landing views while switching between them.
// A filter, page change or disclosure makes the view disposable on departure,
// preserving the initial state on return. Inert removes it from tab order.
const Brand = memo(Logo)
const ProjectTimeline = memo(Projects)
const WorkspaceOverview = memo(Overview)
const ActivityPanel = memo(Inspector)
function LandingView({ active, View }: { active: boolean; View: typeof ProjectTimeline }) {
  // Reset interactive views on departure. Keep pristine views mounted.
  const [state, setState] = useState<'unused' | 'ready' | 'dirty'>(active ? 'ready' : 'unused')
  if (active && state === 'unused') setState('ready')
  if (!active && state === 'dirty') setState('unused')
  if (!active && state !== 'ready') return null
  return (
    <div
      className="landingView"
      aria-hidden={!active}
      inert={!active}
      onChangeCapture={() => setState('dirty')}
      onClickCapture={(event) => {
        if ((event.target as Element).closest('button,summary')) setState('dirty')
      }}
    >
      <View />
    </div>
  )
}

// Only the old and new routes need to update their icons and active states.
const PageLink = memo(function PageLink({
  name,
  active,
  count,
  go,
}: {
  name: Page
  active: boolean
  count: number
  go: (page: Page) => void
}) {
  const Icon = pages[name]
  const icon = useMemo(() => <Icon />, [Icon])
  return (
    <a
      title={name}
      aria-label={name}
      aria-current={active ? 'page' : undefined}
      href={'#' + slugs[name]}
      onClick={(e) => {
        if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
        e.preventDefault()
        go(name)
      }}
    >
      {icon}
      <span>{name}</span>
      {!!count && <b>{count}</b>}
    </a>
  )
})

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
  const [inspect, inspectActivity] = useState(false)
  const [clock, tick] = useState(Date.now())
  const names = useMemo(() => displayNames(data), [data?.tasks])
  const lastPage = useRef(page)
  const snapshot = useRef<Snapshot | undefined>(undefined)
  const sequence = useRef(0)
  const refresh = useCallback(async (silent = false, afterWrite = false) => {
    const n = ++sequence.current
    if (!silent) loading(true)
    try {
      const prior = snapshot.current
      const reply = await api<Snapshot | { unchanged: true }>({
        op: 'state',
        incremental: true,
        ifCurrent: (silent || afterWrite) && prior ? prior.snapshotId : '',
      }, prior)
      if (n !== sequence.current) return
      if ('unchanged' in reply) {
        // Keep the snapshot identity. The separate clock already notified
        // relative timestamps and the independently stored notebook.
        error('')
        return
      }
      const v = reply
      v.tasks.sort((a, b) => latest(b) - latest(a))
      snapshot.current = v
      setData(v)
      setSelected((id) => id || v.tasks[0]?.spec.id || '')
      error('')
    } catch (e) {
      if (n === sequence.current) {
        snapshot.current = undefined
        error((e as Error).message)
      }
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
      const next = currentPage()
      if (next === lastPage.current) window.scrollTo(0, 0)
      setPage(next)
      show(null)
      mob(false)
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
  useLayoutEffect(() => {
    document.title = page + ' · Center'
    if (lastPage.current !== page) {
      lastPage.current = page
      focusHeading()
    }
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
      if (!document.querySelector('dialog[open]') && document.activeElement?.tagName !== 'H1')
        trigger?.focus()
    }
  }, [mobile])
  const toggle = useCallback(() => mode((v) => (v === 'light' ? 'dark' : 'light')), [])
  const dismiss = useCallback(() => inspectActivity(false), [])
  const open = useCallback((m: Modal) => {
    if (m.task) setSelected(m.task.spec.id)
    show(m)
    mob(false)
  }, [])
  const go = useCallback((p: Page, id?: string) => {
    if (id) setSelected(id)
    // React already handles this change. Avoid a second navigation and
    // layout flush via hashchange. History traversal still changes the hash.
    if (currentPage() !== p) {
      window.history.pushState(null, '', '#' + slugs[p])
    } else {
      // Same-page fragment changes also drive the approval tabs.
      location.hash = slugs[p]
      window.scrollTo(0, 0)
    }
    setPage(p)
    show(null)
    mob(false)
  }, [])
  const commit = useCallback(
    async (body: object, note: string) => {
      const result = await api<{ code?: number; text?: string }>(body)
      const msg =
        result.code === 2
          ? 'Request sent to the approval inbox'
          : result.code === 3
            ? 'Request declined. Open the task history to see why.'
            : note
      show(null)
      notice(msg)
      await refresh(false, true)
      if ('op' in body && body.op === 'new') go('Task board')
    },
    [go, refresh],
  )
  // Page changes don't change the workspace, pinned task or callbacks.
  const day = new Date().toDateString()
  const context = useMemo(
    () =>
      data && {
        ...names,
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
      },
    [names, data, open, go, commit, refresh, theme, toggle, selected, day],
  )
  const blocked = !!(err || data?.inbox.incomplete || data?.planning.error)
  useEffect(() => {
    if (blocked && modal && modal.kind !== 'settings') show(null)
  }, [blocked, modal])
  const count = useMemo(
    () => (!blocked && data?.inbox.rows.filter((r) => r.need === 'approval').length) || 0,
    [blocked, data],
  )
  const alerts = useMemo(() => {
    const planState = data && plans(data)
    return (
      blocked ||
      (planState &&
        data?.tasks.some(
          (t) =>
            t.verify.shipment === 'unreported' &&
            (planState(t.spec.id).date || planState(t.spec.id).waiting.length),
        )) ||
      data?.inbox.incomplete ||
      !!(data && (checkProblems(data.tasks).length || missingChecks(data.tasks).length)) ||
      data?.inbox.rows.some((r) =>
        ['approval', 'incident', 'settlement', 'failed'].includes(r.need),
      )
    )
  }, [data, blocked, day])
  const landing = data && data.tasks.length > 24 && (page === 'Projects' || page === 'Overview')
  const task = useMemo(() => data?.tasks.find((t) => t.spec.id === selected), [data, selected])
  // Overview and Projects have the same actions. Keep the controls mounted
  // across a route change, but replace handlers when their target changes.
  const evidenceTask = page === 'Evidence' ? task : undefined
  const newSkill = page === 'Skill library'
  const create = useCallback(() =>
    open(newSkill ? { kind: 'pack' } : evidenceTask
      ? { kind: 'proof', task: evidenceTask }
      : { kind: 'create' }),
    [newSkill, evidenceTask, open],
  )
  const canCreate = !blocked && ![
    'Handoffs', 'Analytics', 'Approvals', 'Experiments',
    'Simulation', 'Knowledge', 'Budgets',
  ].includes(page)
  const headingActions = useMemo(() => (
    <div className="actions">
      <button className="refresh" aria-label="Refresh workspace"
        onClick={() => refresh()} disabled={busy}>
        <RefreshCw className={busy ? 'spin' : ''} /> <span>Refresh</span>
      </button>
      {canCreate && (
        <button className="primary" onClick={create}>
          <Plus />
          {newSkill ? 'New skill' : evidenceTask ? 'Add evidence' : 'New task'}
        </button>
      )}
    </div>
  ), [busy, refresh, create, canCreate, newSkill, evidenceTask])
  // Stable workspace controls have no route-dependent state. Keep their
  // buttons and icons intact when only the active navigation link changes.
  const sideTools = useMemo(
    () => (
      <div className="sidebottom">
        <button
          className="plain"
          title="Activity"
          aria-label="Activity"
          aria-pressed={inspect}
          disabled={blocked || !data?.tasks.length}
          onClick={() => {
            inspectActivity(!inspect)
            mob(false)
          }}
        >
          <Clock3 />
          <span>Activity</span>
        </button>
        <button
          disabled={blocked}
          className="plain"
          title="Task guide"
          onClick={() => open({ kind: 'guide' })}
        >
          <ListChecks />
          <span>Task guide</span>
        </button>
        <button title="Settings" className="plain" onClick={() => open({ kind: 'settings' })}>
          <Settings />
          <span>Settings</span>
        </button>
        <button
          className="engine plain"
          title="Workspace details"
          aria-label="Workspace details"
          disabled={!data}
          data-offline={blocked}
          onClick={() => open({ kind: 'settings' })}
        >
          <div className="engineIcon">
            <Laptop size={17} />
          </div>
          <span>
            <strong>{data?.demo ? 'Practice mode' : 'On this device'}</strong>
            <small>
              <i />
              {blocked
                ? 'Refresh needed'
                : !data
                  ? 'Opening…'
                  : data.demo
                    ? 'Temporary data'
                    : 'Local workspace'}
            </small>
          </span>
        </button>
      </div>
    ),
    [blocked, data, inspect, open],
  )
  // Navigation only changes the breadcrumb. Keep the other topbar controls
  // and the localized overview date stable across route changes.
  const menuControls = useMemo(() => (
    <>
      <button
        className="icon narrow"
        aria-label="Open menu"
        aria-expanded={mobile}
        aria-controls="sidebar"
        onClick={() => mob(true)}
      >
        <Menu />
      </button>
      <button
        aria-label="Toggle sidebar"
        aria-expanded={!compact}
        aria-controls="sidebar"
        className="icon wideOnly"
        onClick={() => collapse(!compact)}
      >
        <PanelLeft />
      </button>
      <span className="vert" />
    </>
  ), [mobile, compact])
  const workspaceActions = useMemo(
    () => (
      <>
        <div className="spacer" />
        <button
          disabled={!data || blocked}
          className="find"
          aria-label="Search"
          onClick={() => open({ kind: 'search' })}
        >
          <Search />
          <span>Search workspace</span>
          <kbd>{navigator.platform.startsWith('Mac') ? '⌘ K' : 'Ctrl K'}</kbd>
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
          disabled={!data || blocked}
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
          aria-label="Workspace settings"
          disabled={!data}
          onClick={() => open({ kind: 'settings' })}
        >
          <UserRound size={17} />
        </button>
      </>
    ),
    [alerts, blocked, data, open, theme, toggle],
  )
  const overviewDate = useMemo(
    () => new Date(clock).toLocaleDateString('en-US', {
      weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
    }),
    [clock],
  )
  const nav = (names: Page[]) =>
    names.map((name) => (
      <PageLink
        key={name}
        name={name}
        active={page === name}
        count={name === 'Approvals' ? count : 0}
        go={go}
      />
    ))
  return (
    <div className={'app' + (mobile ? ' menuOpen' : '') + (compact ? ' compactNav' : '')}>
      {mobile && <div className="scrim" onClick={() => mob(false)} />}
      {data && !mobile && (
        <button className="skipLink" onClick={focusHeading}>
          Skip to main content
        </button>
      )}
      <aside
        id="sidebar"
        role={mobile ? 'dialog' : undefined}
        aria-modal={mobile || undefined}
        aria-label="Workspace menu"
        onKeyDown={(e) => {
          if (!mobile || e.key !== 'Tab') return
          const stops = e.currentTarget.querySelectorAll<HTMLElement>('button:enabled, a[href]')
          const first = stops[0],
            last = stops[stops.length - 1]
          if (e.shiftKey && e.target === first) {
            e.preventDefault()
            last.focus()
          } else if (!e.shiftKey && e.target === last) {
            e.preventDefault()
            first.focus()
          }
        }}
      >
        <div className="brandarea">
          <Brand />
          <button aria-label="Close menu" className="icon narrow" onClick={() => mob(false)}>
            <X />
          </button>
        </div>
        <nav aria-label="Workspace">
          <small>Workspace</small>
          {nav(['Overview', 'Today', 'Task board', 'Projects', 'Approvals', 'Budgets'])}
          <small>Resources</small>
          {nav(['Skill library', 'Evidence', 'Knowledge', 'Handoffs'])}
          <small>Analysis</small>
          {nav(['Analytics', 'Experiments', 'Simulation'])}
        </nav>
        {sideTools}
      </aside>
      <div className="workspace" inert={mobile}>
        <header className="topbar">
          {menuControls}
          <button
            className="plain location"
            disabled={!data}
            onClick={() => open({ kind: 'settings' })}
          >
            <span>{data?.demo ? 'Demo workspace' : 'Local workspace'}</span>
            <ChevronRight size={15} />
            <strong>{page}</strong>
          </button>
          {workspaceActions}
        </header>
        {data && context ? (
          <AppContext.Provider value={context}>
            <div className={inspect && !blocked ? 'withInspector' : undefined}>
              <main
                key={landing ? 'landing' : page}
                className={landing && !blocked ? 'largeLanding' : undefined}
              >
                <div className="heading">
                  <div>
                    <h1 tabIndex={-1}>{page}</h1>
                    <p>{subtitles[page] || overviewDate}</p>
                  </div>
                  {headingActions}
                </div>
                {blocked ? (
                  <section className="panel workStack">
                    <h2>Workspace needs attention</h2>
                    <ErrorBox
                      error={
                        err ||
                        data.planning.error ||
                        'Some records could not be verified. Affected tasks · ' +
                          data.inbox.errors.join(', ')
                      }
                    />
                    <p>
                      Decisions and totals are unavailable. Check the workspace, reconcile any later
                      costs against a separate record, then refresh.
                    </p>
                    <Recovery />
                  </section>
                ) : (
                  <>
                    {!data.tasks.length && ['Today', 'Overview'].includes(page) && (
                      <section className="panel workStack">
                        <h2>Start with one small task</h2>
                        <p>
                          Choose the goal, limit and tools. Add a test for each requirement, review
                          a request, then collect the evidence for a handoff. Approvals only record
                          your decision.
                        </p>
                        <small>
                          {data.demo
                            ? 'Practice changes disappear when the demo stops.'
                            : 'Work stays on this device. Save a backup in Settings.'}
                        </small>
                        <div className="actions">
                          <button onClick={create}>Set up a task</button>
                          <button onClick={() => go('Skill library')}>Explore skills</button>
                        </div>
                      </section>
                    )}
                    {(data.usage.size >= data.usage.limit * 0.75 || data.usage.tasks >= 7500) && (
                      <div className="callout">
                        Approaching the dashboard limit · {data.usage.tasks} of 10,000 tasks ·{' '}
                        {(data.usage.size / 1048576).toFixed(1)} of 32 MiB. Back up before adding
                        more work.{' '}
                        <button className="link" onClick={() => open({ kind: 'settings' })}>
                          Check workspace
                        </button>
                      </div>
                    )}
                    {landing ? (
                      <RefreshClock.Provider value={clock}>
                        <div className="landingViews">
                          <LandingView View={ProjectTimeline} active={page === 'Projects'} />
                          <LandingView View={WorkspaceOverview} active={page === 'Overview'} />
                        </div>
                      </RefreshClock.Provider>
                    ) : page === 'Today' ? (
                      <Today />
                    ) : page === 'Projects' ? (
                      <Projects />
                    ) : page === 'Knowledge' ? (
                      <Knowledge clock={clock} />
                    ) : page === 'Experiments' ? (
                      <Lab />
                    ) : page === 'Budgets' ? (
                      <BudgetPlanner expanded />
                    ) : page === 'Simulation' && task ? (
                      <Simulation
                        key={[
                          task.spec.id,
                          task.history.length,
                          task.available,
                          data.tasks.map((t) => t.funding).join(),
                          data.planning.revision,
                        ].join('/')}
                        t={task}
                      />
                    ) : page === 'Overview' ? (
                      <Overview />
                    ) : page === 'Task board' ? (
                      <Board />
                    ) : page === 'Approvals' ? (
                      <Approvals />
                    ) : page === 'Skill library' ? (
                      <Skills />
                    ) : page === 'Analytics' ? (
                      <>
                        <Analytics />
                        <Cohorts />
                      </>
                    ) : task ? (
                      page === 'Evidence' ? (
                        <Evidence key={task.spec.id} t={task} />
                      ) : (
                        <Handoffs key={task.spec.id} t={task} />
                      )
                    ) : selected ? (
                      <section className="panel dialogbody">
                        <h2>Selected task unavailable</h2>
                        <p>
                          We couldn’t open “{selected}”. Refresh after checking its file or choose
                          another task.
                        </p>
                        {!!data.tasks.length && <TaskSelect tasks={data.tasks} />}
                      </section>
                    ) : (
                      <Empty
                        heading="No tasks yet"
                        detail="Create a task to collect evidence and prepare handoffs."
                        action="New task"
                        onClick={create}
                      />
                    )}
                  </>
                )}
              </main>
              {inspect && !blocked && <ActivityPanel dismiss={dismiss} />}
            </div>
            {modal && (!blocked || modal.kind === 'settings') && (
              <DialogShell key={modal.kind}>
                <Dialogs m={modal} blocked={blocked} />
              </DialogShell>
            )}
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
                <Recovery />
              </>
            ) : (
              <div className="skeleton" role="status" aria-label="Loading workspace" />
            )}
          </main>
        )}
      </div>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
