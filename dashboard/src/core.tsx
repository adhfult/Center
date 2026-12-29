import { assemble, type Snapshot } from './refresh'
import {
  createContext,
  useContext,
  ReactNode,
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react'
import {
  LayoutDashboard,
  CalendarDays,
  GitBranch,
  NotebookText,
  FlaskConical,
  SlidersHorizontal,
  Columns3,
  Inbox,
  Blocks,
  Files,
  ChartNoAxesCombined,
  PackageOpen,
  Terminal,
  ScanEye,
  PenLine,
  BookOpen,
  Layers,
  ChartColumn,
  FileText,
  Send,
  Trash2,
  Wallet,
  Search,
  Globe,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  X,
  ShieldCheck,
  Braces,
  Component,
} from 'lucide-react'

export const pages = {
  Overview: LayoutDashboard,
  Today: CalendarDays,
  Projects: GitBranch,
  Budgets: Wallet,
  Knowledge: NotebookText,
  Experiments: FlaskConical,
  Simulation: SlidersHorizontal,
  'Task board': Columns3,
  Approvals: Inbox,
  'Skill library': Blocks,
  Evidence: Files,
  Analytics: ChartNoAxesCombined,
  Handoffs: PackageOpen,
}
export type Page = keyof typeof pages
export const roleNames = {
  local: 'On this device',
  coding: 'Coding',
  triage: 'Initial review',
  red_team: 'Independent review',
}
export const roles = ['local', 'coding', 'triage', 'red_team'] as const
export type Routes = Record<(typeof roles)[number], string>
export const perms = ['read', 'write', 'delete', 'send', 'spend', 'publish']
export type Pack = {
  name: string
  purpose: string
  tools: string[]
  inputs: string[]
  outputs: string[]
  permissions: string[]
  tests: string[]
  cost_estimate_cents: string
  metadata?: {
    version: string
    max_cost_cents: string
    audience: string
    source_note: string
    input_types: string[]
    output_checks: { test: string; output: string }[]
  }
}
export type RequiredTest = { criterion: string; method: string; expected: string; target: string }
export function testDescription({ method, expected, target }: RequiredTest) {
  const draft = target === 'draft' ? 'The draft' : `Draft “${target}”`
  switch (method) {
    case 'quote':
      return `“${expected}” must appear exactly once in source “${target}”.`
    case 'max_words':
      return `${draft} must have at most ${expected} ${expected === '1' ? 'word' : 'words'}.`
    case 'contains':
      return `${draft} must include “${expected}”.`
    case 'heading':
      return `${draft} must start with “# ${expected}” followed by a space or the end of the text.`
    case 'json_field':
      return `${draft} must be a flat JSON object with string values and a “${expected}” field.`
    default:
      return 'Unknown test. Check your version of Center.'
  }
}
export type Spec = {
  required_tests?: { version: number; tests: RequiredTest[] }
  id: string
  goal: string
  constraints: string[]
  allowed_tools: Record<string, string[]>
  approval_gates: string[]
  acceptance: string[]
  routes: Routes
  budget_cents: string
}
type EventData =
  | {
      op: 'request'
      role: keyof Routes
      skill: string
      tool: string
      target: string
      permission: string
      ceiling_cents: string
    }
  | { op: 'approve' | 'reject'; id: number; reason: string }
  | { op: 'settle'; id: number; actual_cents: string }
  | { op: 'evidence'; kind: string; reference: string; detail: string }
  | { op: 'record'; kind: string; args: string[] }
  | {
      op: 'outcome'
      status: string
      revenue_cents: string
      feedback: string
      minutes: number
      stars: number
    }
  | { op: 'resume' | 'omitted' }

// Optional never fields allow display code to read a field conditionally,
// while requiring the correct payload whenever a specific action is built.
type Keys<T> = T extends unknown ? keyof T : never
type EventVariant<T> = T extends unknown
  ? T & Partial<Record<Exclude<Keys<EventData>, keyof T>, never>>
  : never
export type Action = EventVariant<EventData>
export type Entry = {
  unix_seconds: number
  action: Action
  verdict: string | null
  receipt?: { operation_id: string; rule: string }
}
export type Check = {
  criterion: string
  label: string
  status: string
  event: string
  target: string
  conflict: string
}
export type Task = {
  work: {
    waiting: string[]
    incomplete: number
    ready: boolean
    complete: boolean
    unavailable: boolean
  }
  version: number
  spec: Spec
  skills: Pack[]
  history: Entry[]
  funding: string
  loss: string
  spent: string
  held: string
  available: string
  verify: {
    readiness: string
    shipment: string
    criteria: Check[]
    approvals: string
    holds: string
    incidents: string
    observations: string[]
    objections: {
      event: string
      criterion: string
      target: string
      source: string
      resolution: string
    }[]
  }
}
export type Row = {
  task: string
  need: string
  permission: string
  rule: string
  event: number
  ceiling_cents: string
  available_cents: string
  since: number
  revision: number
}
export type Workspace = {
  usage: { size: number; limit: number; tasks: number }
  skillsHistory: Pack[]
  planning: import('./Planning').Planning
  groups: { name: string; cap: string; members: string[]; enrolled_at?: number[] }[]
  reviewModel?: string
  localModel?: string
  version: 1
  backend: string
  demo: boolean
  tasks: Task[]
  inbox: { rows: Row[]; errors: string[]; incomplete: boolean }
  packs: Pack[]
  routes: Routes
}
export type Decision = {
  verdict: string
  rule: string
  available_cents: string
  requested_cents: string
  shortfall_cents: string
  after_cents: string
  next_step: string
  task_grant: boolean
  skill_grant: boolean
  spend_grant: boolean
}
export type Modal = {
  kind:
    | 'task'
    | 'create'
    | 'review'
    | 'money'
    | 'refund'
    | 'request'
    | 'outcome'
    | 'pack'
    | 'routes'
    | 'proof'
    | 'search'
    | 'record'
    | 'guide'
    | 'settings'
    | 'agents'
    | 'alerts'
    | 'log'
    | 'start'
  task?: Task
  check?: Check
  row?: Row
  pack?: Pack
  action?: string
}
// Only surface identifiers when human-readable names would be ambiguous.
export function displayNames(data?: Workspace) {
  const goals = new Map<string, number>()
  const skills = new Map<string, number>()
  if (data) {
    for (const { spec } of data.tasks) goals.set(spec.goal, (goals.get(spec.goal) || 0) + 1)
    for (const { name } of catalog(data))
      skills.set(title(name), (skills.get(title(name)) || 0) + 1)
  }
  return {
    taskName: (t: Task) =>
      (goals.get(t.spec.goal) || 0) > 1 ? t.spec.goal + ' · ' + t.spec.id : t.spec.goal,
    skillName: (name: string) => ((skills.get(title(name)) || 0) > 1 ? name : title(name)),
  }
}
type Context = ReturnType<typeof displayNames> & {
  data: Workspace
  open: (m: Modal) => void
  close: () => void
  go: (p: Page, id?: string) => void
  commit: (body: object, message: string) => Promise<void>
  refresh: () => Promise<void>
  notice: (msg: string) => void
  theme: string
  toggle: () => void
  selected: string
  setSelected: (id: string) => void
}
// Consumers of wall time can refresh without invalidating all workspace views.
export const RefreshClock = createContext(0)
export const useRefreshClock = () => useContext(RefreshClock)
export const AppContext = createContext<Context>(null!)
export const useCenter = () => useContext(AppContext)
const instance = document.querySelector<HTMLMetaElement>('meta[name="center-instance"]')!.content
export async function api<T>(body: object, prior?: Snapshot): Promise<T> {
  let response: Response
  try {
    const compare =
      'op' in body &&
      body.op === 'recovery' &&
      'action' in body &&
      body.action === 'compare' &&
      'checkpoint' in body &&
      typeof body.checkpoint === 'string'
        ? body.checkpoint
        : undefined
    response = await fetch(compare === undefined ? '/api' : '/checkpoint', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Center': '1',
        'X-Center-Instance': instance,
      },
      body: compare ?? JSON.stringify(body),
      signal: AbortSignal.timeout(
        'op' in body && body.op === 'recovery'
          ? 300000
          : 'op' in body && (body.op === 'advise' || body.op === 'critique' || body.op === 'reviewRun')
            ? 155000
            : 60000,
      ),
    })
  } catch {
    throw Error('Cannot reach Center. Check the local server, then refresh before retrying.')
  }
  let payload = await response.json()
  if (!response.ok) throw Error(payload.error || 'Request failed. Refresh and try again.')
  const op = 'op' in body && body.op
  const invalid = () => {
    throw Error('This view needs a matching version of Center. Reload to try again.')
  }
  if (!payload || typeof payload !== 'object') invalid()
  if (op === 'state') {
    if (
      payload.unchanged === true &&
      'ifCurrent' in body &&
      body.ifCurrent &&
      Object.keys(payload).length === 1
    )
      return payload
    if (
      'unchanged' in payload ||
      ('ifCurrent' in body && !/^[0-9a-f]{64}$/.test(payload.snapshotId))
    )
      invalid()
    if (
      payload.version !== 1 ||
      !payload.usage ||
      !payload.planning ||
      !Array.isArray(payload.groups) ||
      !Array.isArray(payload.skillsHistory) ||
      !Array.isArray(payload.tasks) ||
      !Array.isArray(payload.packs) ||
      !Array.isArray(payload.inbox?.rows) ||
      !Array.isArray(payload.inbox?.errors)
    )
      invalid()
    // Inbox entries may reference unchanged siblings. Validate the entire reconstructed
    // snapshot, including every balance and revision. The prior is never sent to the API.
    if ('deltaFrom' in payload || 'taskOrder' in payload) {
      if (!('incremental' in body && body.incremental === true && 'ifCurrent' in body &&
            body.ifCurrent === payload.deltaFrom && Array.isArray(payload.taskOrder)) ||
          payload.inbox.incomplete || payload.planning.error) invalid()
      payload = assemble(prior, payload)
    }
    if (payload.usage.tasks !== payload.tasks.length) invalid()
    const tasks = new Map<string, Task>()
    for (const task of payload.tasks) {
      if (
        !validTask(task, false) ||
        !Array.isArray(task.work?.waiting) ||
        typeof task.work?.ready !== 'boolean' ||
        !Array.isArray(task.verify.objections) ||
        tasks.has(task.spec.id)
      )
        invalid()
      tasks.set(task.spec.id, task)
    }
    for (const row of payload.inbox.rows as Row[]) {
      const t = tasks.get(row.task)
      if (
        !t ||
        row.revision !== t.history.length ||
        !amount(row.ceiling_cents) ||
        row.available_cents !== t.available ||
        (['approval', 'settlement', 'incident'].includes(row.need) &&
          t.history[row.event - 1]?.action.op !== 'request')
      )
        invalid()
    }
  }
  if (op === 'detail' && !validTask(payload, true)) invalid()
  if (
    (op === 'preview' || op === 'explain') &&
    (!payload.current ||
      !amount(payload.current.available_cents) ||
      !amount(payload.current.requested_cents) ||
      !amount(payload.current.shortfall_cents) ||
      !amount(payload.current.after_cents))
  )
    invalid()
  if (
    op === 'packet' &&
    !['SPEC.md', 'EVIDENCE.md', 'ACCEPTANCE.md'].every(
      (k) => typeof payload.files?.[k] === 'string',
    )
  )
    invalid()
  return payload
}
const amount = (s: unknown) =>
  typeof s === 'string' && /^\d{1,20}$/.test(s) && BigInt(s) <= 18446744073709551615n
function validTask(t: Task, full: boolean) {
  return (
    t &&
    [1, 2].includes(t.version) &&
    typeof t.spec?.id === 'string' &&
    typeof t.spec.goal === 'string' &&
    Array.isArray(t.skills) &&
    t.skills.length > 0 &&
    [t.spec.budget_cents, t.available, t.held, t.spent, t.loss].every(amount) &&
    /^[a-f0-9]{64}$/.test(t.funding) &&
    Array.isArray(t.verify?.criteria) &&
    Array.isArray(t.history) &&
    t.history.every(({ action: a, unix_seconds }) => {
      if (!Number.isSafeInteger(unix_seconds)) return false
      switch (a?.op) {
        case 'omitted':
          return !full
        case 'resume':
          return true
        case 'request':
          return (
            amount(a.ceiling_cents) &&
            typeof a.target === 'string' &&
            typeof a.skill === 'string' &&
            perms.includes(a.permission)
          )
        case 'approve':
        case 'reject':
          return Number.isInteger(a.id) && typeof a.reason === 'string'
        case 'settle':
          return Number.isInteger(a.id) && amount(a.actual_cents)
        case 'record':
          return (
            typeof a.kind === 'string' &&
            Array.isArray(a.args) &&
            a.args.every((x) => typeof x === 'string')
          )
        case 'outcome':
          return amount(a.revenue_cents) && typeof a.feedback === 'string'
        case 'evidence':
          return full && typeof a.reference === 'string' && typeof a.detail === 'string'
        default:
          return false
      }
    })
  )
}

export function useTaskDetail(t: Task | undefined) {
  const [attempt, setAttempt] = useState(0)
  const source =
    t &&
    [t.spec.id, t.history.length, t.available, t.funding, JSON.stringify(t.work), attempt].join('/')
  const [view, set] = useState<{ summary?: Task; source?: string; task?: Task; error: string }>({
    error: '',
  })
  useEffect(() => {
    if (!t) return
    let current = true
    api<Task>({
      op: 'detail',
      id: t.spec.id,
      revision: t.history.length,
      balance: t.available,
      funding: t.funding,
    })
      .then((task) => {
        if (
          task.spec.id !== t.spec.id ||
          task.history.length !== t.history.length ||
          task.funding !== t.funding ||
          task.available !== t.available
        )
          throw Error('This task changed. Refresh to see the latest version.')
        if (current) set({ summary: t, source, task, error: '' })
      })
      .catch((e) => {
        if (current) set({ summary: t, source, error: e.message })
      })
    return () => {
      current = false
    }
  }, [source, t])
  const result =
    view.summary === t && view.source === source ? view : { task: undefined, error: '' }
  return { ...result, retry: () => setAttempt((n) => n + 1) }
}
export const eventBody = (t: Task, verb: string, args: string[], key: string) => ({
  op: 'event',
  id: t.spec.id,
  revision: t.history.length,
  balance: t.available,
  funding: t.funding,
  key,
  verb,
  args,
})
export const lines = (s: string) =>
  s
    .split('\n')
    .map((v) => v.trim())
    .filter(Boolean)
export function cents(v: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(v.trim()))
    throw Error('Use a nonnegative amount with up to two decimal places.')
  const [whole, dec = ''] = v.trim().split('.')
  return (BigInt(whole) * 100n + BigInt(dec.padEnd(2, '0'))).toString()
}
export const dollars = (x: string | bigint | number = 0) => {
  const v = BigInt(x),
    n = v < 0n ? -v : v
  return (v < 0n ? '-' : '') + (n / 100n).toString() + '.' + (n % 100n).toString().padStart(2, '0')
}
export const countLabel = (n: number, noun: string, plural = noun + 's') =>
  n + ' ' + (n === 1 ? noun : plural)

export const money = (x: string | bigint | number = 0) =>
  dollars(x).replace(/^(-?)(\d+)/, (_, sign, p) => sign + '$' + BigInt(p).toLocaleString('en-US'))
export const sum = (values: (bigint | string | number)[]) =>
  values.reduce<bigint>((total, v) => total + BigInt(v), 0n)
export const latest = (t: Task) => t.history.at(-1)?.unix_seconds || 0
export const date = (s: number) =>
  new Date(s * 1000).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
export const ago = (s: number) => {
  const minutes = Math.floor((Date.now() / 1000 - s) / 60)
  return minutes < 1
    ? 'Just now'
    : minutes < 60
      ? minutes + 'm ago'
      : minutes < 1440
        ? Math.floor(minutes / 60) + 'h ago'
        : Math.floor(minutes / 1440) + 'd ago'
}
export const label = (s: string) => s.replace(/[-_]/g, ' ').replace(/^./, (x) => x.toUpperCase())
export const title = (s: string) => label(s).replace(/\b[a-z]/g, (c) => c.toUpperCase())
const plainStatus = new Map(
  Object.entries({
    stale_source: 'Source changed',
    review_support: 'Recheck support',
    critical_review: 'Required claim needs review',
    critical_current: 'Required claim supported',
    proof_critical: 'Required claim',
    stale_artifact: 'Draft changed',
    conflict: 'Results disagree',
    reported: 'Reported pass',
    reported_fail: 'Reported failure',
    missing: 'Needs a check',
    legacy_report: 'Reported pass',
    legacy_fail: 'Reported failure',
    blocked: 'Needs attention',
    corrected: 'Withdrawn',
    waived: 'Exception granted',
    verified: 'Selected checks passed',
    ambiguous_quote: 'Multiple matches',
    missing_quote: 'Quote missing',
    forbidden: 'Not allowed',
    over_budget: 'Over budget',
    incident: 'Cost overrun',
    loss: 'Confirmed excess cost',
    critical: 'Required claim',
    settlement: 'Cost on hold',
    approval: 'Needs approval',
    unique: 'One match',
    killed: 'Stopped',
    parked: 'Paused',
    Queued: 'Not started',
    Incident: 'Cost overrun',
  }),
)
export const statusLabel = (s: string) =>
  plainStatus.get(s.toLowerCase()) ?? plainStatus.get(s) ?? label(s)
export const isActive = (t: Task) => t.verify.shipment === 'unreported'
export function status(t: Task) {
  if (!isActive(t)) return label(t.verify.shipment)
  if (Number(t.verify.incidents)) return 'Incident'
  if (Number(t.verify.approvals)) return 'Awaiting approval'
  if (t.work.unavailable) return 'Review workspace'
  if (t.work.ready) return 'Ready to close'
  if (t.verify.readiness === 'verified') return 'Plan unfinished'
  return t.history.length ? 'In progress' : 'Queued'
}
export function describe(a: Action) {
  switch (a.op) {
    case 'request':
      return label(a.permission) + ' · ' + a.target + ' · ' + money(a.ceiling_cents)
    case 'evidence':
      return a.reference + ' · ' + a.detail
    case 'outcome':
      return label(a.status) + ' · ' + money(a.revenue_cents) + ' · ' + a.feedback
    case 'settle':
      return 'Request #' + a.id + ' · ' + money(a.actual_cents)
    case 'record': {
      const [first, second, third, fourth, fifth] = a.args
      switch (a.kind) {
        case 'proof_check':
          return (
            label(third) + ' · ' + fourth + ' · record #' + second + (fifth ? ' · ' + fifth : '')
          )
        case 'proof_artifact':
          return third + ' · ' + second + ' · ' + fourth
        case 'proof_source':
          return second + ' · ' + third + ' · ' + label(fourth)
        case 'proof_quote':
          return '“' + second + '” · ' + third
        case 'proof_correct':
          return 'Record #' + first + ' · ' + second
        case 'proof_waive':
          return 'Exception for record #' + second + ' · ' + third
        case 'loss':
        case 'refund':
        case 'resolve':
        case 'incident':
          return 'Request #' + first + ' · ' + money(second) + (third ? ' · ' + third : '')
        case 'observe':
          return (
            (first === 'ship' ? 'Shipment' : first === '7d' ? '7 days' : '30 days') +
            ' · ' +
            money(second) +
            ' revenue · ' +
            money(third) +
            ' direct costs · ' +
            a.args[6]
          )
        default:
          return a.args.join(' · ')
      }
    }
    case 'omitted':
      return 'Open the task to see this entry'
    case 'resume':
      return 'Task reopened'
    default:
      return 'Request #' + a.id + ' · ' + a.reason
  }
}
const recordNames = new Map(
  Object.entries({
    flag: 'Problem reported',
    resolve_flag: 'Problem resolved',
    artifact: 'Draft or file',
    observe: 'Follow-up',
    correct: 'Correction',
    waive: 'Exception',
    incident: 'Cost overrun',
    loss: 'Confirmed excess cost',
    critical: 'Required claim',
    resolve: 'Cost corrected',
    approve: 'Approval',
    reject: 'Rejection',
    settle: 'Final cost',
    resume: 'Reopened',
    test_pass: 'Reported pass',
    test_fail: 'Reported failure',
  }),
)
export const recordName = (s: string) => recordNames.get(s) ?? label(s)
export const kind = (a: Action) => a.kind?.replace(/^proof_/, '') || a.op
export function catalog(data: Workspace) {
  const map = new Map<string, Pack>()
  for (const p of data.tasks
    .slice()
    .sort((a, b) => a.spec.id.localeCompare(b.spec.id))
    .flatMap((t) => t.skills))
    if (!map.has(p.name)) map.set(p.name, p)
  for (const p of data.packs) map.set(p.name, p)
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name))
}
export function badge(s: string) {
  return [
    'approved',
    'verified',
    'checked',
    'shipped',
    'allowed',
    'pass',
    'test_pass',
    'current',
    'unique',
    'ready',
    'ready to close',
    'selected checks passed',
  ].includes(s.toLowerCase())
    ? 'teal'
    : [
          'pending',
          'in review',
          'awaiting approval',
          'approval',
          'missing',
          'settlement',
          'waived',
          'parked',
          'review required',
        ].includes(s.toLowerCase())
      ? 'amber'
      : [
            'incident',
            'reported_fail',
            'ambiguous_quote',
            'missing_quote',
            'stale_artifact',
            'stale_source',
            'failed',
            'forbidden',
            'over_budget',
            'rejected',
            'killed',
            'test_fail',
            'blocked',
            'conflict',
          ].includes(s.toLowerCase())
        ? 'red'
        : ['in progress', 'active'].includes(s.toLowerCase())
          ? 'blue'
          : 'neutral'
}
export function Status({ value }: { value: string }) {
  return (
    <span className={'status ' + badge(value)}>
      <i />
      {statusLabel(value)}
    </span>
  )
}
export function Mark({ name, size = 34 }: { name: string; size?: number }) {
  const keys = [
    'code-review',
    'research',
    'copywriting',
    'accessibility',
    'analytics',
    'design-audit',
  ]
  const idx = keys.includes(name)
    ? keys.indexOf(name)
    : [...name].reduce((n, c) => n + c.charCodeAt(0), 0) % 8
  const Icon = [Terminal, BookOpen, PenLine, ScanEye, ChartColumn, Layers, Braces, Component][idx]
  return (
    <span
      style={{ width: size, height: size }}
      className={
        'mark ' + ['blue', 'purple', 'teal', 'orange', 'sky', 'pink', 'teal', 'purple'][idx]
      }
    >
      <Icon size={size * 0.54} />
    </span>
  )
}
export function ActionMark({ permission: p }: { permission: string }) {
  const Icon =
    (
      {
        write: PenLine,
        send: Send,
        delete: Trash2,
        spend: Wallet,
        read: Search,
        publish: Globe,
        settlement: Wallet,
        incident: AlertCircle,
      } as Record<string, typeof Wallet>
    )[p] || ShieldCheck
  return (
    <span
      className={
        'mark ' +
        ((
          {
            write: 'blue',
            publish: 'purple',
            spend: 'orange',
            send: 'sky',
            delete: 'red',
            incident: 'red',
          } as Record<string, string>
        )[p] || 'orange')
      }
    >
      <Icon size={18} />
    </span>
  )
}
export function Empty({
  heading,
  detail,
  action,
  onClick,
}: {
  heading: string
  detail: string
  action?: string
  onClick?: () => void
}) {
  return (
    <div className="empty">
      <FileText size={26} />
      <strong>{heading}</strong>
      <span>{detail}</span>
      {action && (
        <button className="link" onClick={onClick}>
          {action}
          <ArrowRight />
        </button>
      )}
    </div>
  )
}
export function TaskSelect({ tasks }: { tasks: Task[] }) {
  const { selected, setSelected, taskName } = useCenter()
  const missing = !tasks.some((t) => t.spec.id === selected)
  return (
    <select
      aria-label="Select task"
      className="task-select"
      value={missing ? '' : selected}
      onChange={(e) => setSelected(e.target.value)}
    >
      {missing && (
        <option disabled value="">
          Choose another task
        </option>
      )}
      {tasks.map((t) => (
        <option key={t.spec.id} value={t.spec.id}>
          {taskName(t)}
        </option>
      ))}
    </select>
  )
}
export function Field({
  name,
  children,
  hint,
}: {
  name: string
  children: ReactNode
  hint?: string
}) {
  return (
    <label className="field">
      <span>{name}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}
export function ErrorBox({ error }: { error: string }) {
  return error ? (
    <div role="alert" className="error">
      <AlertCircle size={18} />
      <span>{error}</span>
    </div>
  ) : null
}
export const actual = (t: Task) => BigInt(t.spent) + BigInt(t.loss)
export function disputedExcess(t: Task) {
  const open = new Map<string, bigint>()
  for (const { action: a } of t.history) {
    if (a.op !== 'record') continue
    if (a.kind === 'incident') {
      const req = t.history[Number(a.args[0]) - 1].action
      if (req.op === 'request') open.set(a.args[0], BigInt(a.args[1]) - BigInt(req.ceiling_cents))
    }
    if (['loss', 'resolve'].includes(a.kind)) open.delete(a.args[0])
  }
  return sum([...open.values()])
}
export function pool(members: Task[], cap: string) {
  const frozen = members.some((t) => Number(t.verify.incidents) > 0)
  const losses = sum(members.map((t) => t.loss))
  const room = BigInt(cap) - sum(members.map((t) => actual(t) + BigInt(t.held) + disputedExcess(t)))
  const usable = sum(members.map((t) => t.available))
  return { frozen, losses, room, free: frozen || room < 0n ? 0n : room < usable ? room : usable }
}
export function refundable(t: Task) {
  const amounts = new Map<number, bigint>()
  for (const { action: a } of t.history) {
    if (a.op === 'settle') amounts.set(a.id, BigInt(a.actual_cents))
    if (a.op !== 'record') continue
    const id = Number(a.args[0])
    if (['loss', 'resolve'].includes(a.kind)) amounts.set(id, BigInt(a.args[1]))
    if (a.kind === 'refund') amounts.set(id, (amounts.get(id) ?? 0n) - BigInt(a.args[1]))
  }
  return [...amounts].filter(([, amt]) => amt > 0n)
}
const Dismiss = createContext<() => void>(() => {})
export function DialogShell({ children }: { children: ReactNode }) {
  const { close: exit } = useCenter()
  const ref = useRef<HTMLDialogElement>(null)
  function close() {
    if (!ref.current?.querySelector('form[aria-busy=true]')) exit()
  }
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      aria-labelledby="modalTitle"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <Dismiss.Provider value={close}>{children}</Dismiss.Provider>
    </dialog>
  )
}
export function Overlay({
  name,
  children,
  wide = false,
}: {
  name: string
  children: ReactNode
  wide?: boolean
}) {
  const close = useContext(Dismiss)
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    ref.current?.closest('dialog')?.classList.toggle('wide', wide)
  }, [wide])
  useEffect(() => {
    const frame = ref.current!
    const first = Array.from(
      frame.querySelectorAll<HTMLElement>('input:enabled, textarea:enabled, select:enabled'),
    ).find((el) => el.getClientRects().length > 0)
    ;(first || frame.querySelector<HTMLElement>('header button'))?.focus({ preventScroll: true })
  }, [])
  return (
    <div ref={ref} className="dialogframe">
      <header>
        <h2 id="modalTitle">{name}</h2>
        <button aria-label="Close" className="icon" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </div>
  )
}
export function Form({
  children,
  submit,
  button,
  disabled = false,
  danger = false,
}: {
  children: ReactNode
  submit: (d: FormData) => Promise<void>
  button: string
  disabled?: boolean
  danger?: boolean
}) {
  const [busy, setBusy] = useState(false),
    [err, error] = useState('')
  const { close } = useCenter()
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (err) body.current?.querySelector('[role=alert]')?.scrollIntoView({ block: 'nearest' })
  }, [err])
  return (
    <form
      aria-busy={busy}
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy || disabled) return
        setBusy(true)
        error('')
        try {
          await submit(new FormData(e.currentTarget))
        } catch (e) {
          error((e as Error).message)
        } finally {
          setBusy(false)
        }
      }}
    >
      <div ref={body} className="dialogbody" inert={busy}>
        {children}
        <ErrorBox error={err} />
      </div>
      <footer>
        <button type="button" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button disabled={disabled || busy} className={danger ? 'danger' : 'primary'}>
          {busy ? 'Saving…' : button}
        </button>
      </footer>
    </form>
  )
}
export const value = (d: FormData, key: string) => String(d.get(key) || '').trim()
export const receipts = () => 'web-' + crypto.randomUUID()
export function Ready({ checked }: { checked: boolean }) {
  return checked ? (
    <CheckCircle2 size={17} className="good" />
  ) : (
    <AlertCircle size={17} className="warn" />
  )
}

export function checkProblems(tasks: Task[]) {
  return tasks.filter(
    (t) =>
      (t.verify.shipment === 'shipped' && t.verify.readiness !== 'verified') ||
      t.verify.observations.some((s) => / (review_support|critical_review)$/.test(s)) ||
      t.verify.objections.some((o) => !o.resolution) ||
      t.verify.criteria.some((c) =>
        [
          'failed',
          'reported_fail',
          'legacy_fail',
          'conflict',
          'corrected',
          'ambiguous_quote',
          'missing_quote',
          'stale_source',
          'stale_artifact',
        ].includes(c.status),
      ),
  )
}
