import { createContext, useContext, ReactNode, useState, useEffect, useRef } from 'react'
import {
  LayoutDashboard,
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
  'Task board': Columns3,
  Approvals: Inbox,
  'Skill library': Blocks,
  Evidence: Files,
  Analytics: ChartNoAxesCombined,
  Handoffs: PackageOpen,
}
export type Page = keyof typeof pages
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
export type Spec = {
  id: string
  goal: string
  constraints: string[]
  allowed_tools: Record<string, string[]>
  approval_gates: string[]
  acceptance: string[]
  routes: Routes
  budget_cents: string
}
export type Action = {
  op: string
  kind: string
  args: string[]
  role: keyof Routes
  skill: string
  tool: string
  target: string
  permission: string
  ceiling_cents: string
  id: number
  actual_cents: string
  status: string
  revenue_cents: string
  feedback: string
  minutes: number
  stars: number
  reason: string
  reference: string
  detail: string
}
export type Entry = {
  unix_seconds: number
  action: Action
  verdict: string | null
  receipt?: { operation_id: string; rule: string }
}
export type Check = { criterion: string; label: string; status: string; event: string; target: string }
export type Task = {
  version: number
  spec: Spec
  skills: Pack[]
  history: Entry[]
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
    | 'request'
    | 'outcome'
    | 'pack'
    | 'routes'
    | 'proof'
    | 'search'
    | 'settings'
    | 'agents'
    | 'alerts'
    | 'log'
    | 'start'
  task?: Task
  row?: Row
  pack?: Pack
  action?: string
}
type Context = {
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
export const AppContext = createContext<Context>(null!)
export const useCenter = () => useContext(AppContext)
const instance = document.querySelector<HTMLMetaElement>('meta[name="center-instance"]')!.content
export async function api<T>(body: object): Promise<T> {
  let response: Response
  try {
    response = await fetch('/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Center': '1', 'X-Center-Instance': instance },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(40000),
    })
  } catch {
    throw Error('Cannot reach Center. Check the local server, then refresh before retrying.')
  }
  const payload = await response.json()
  if (!response.ok) throw Error(payload.error || 'Request failed. Refresh and try again.')
  return payload
}
export const eventBody = (t: Task, verb: string, args: string[], key: string) => ({
  op: 'event',
  id: t.spec.id,
  revision: t.history.length,
  balance: t.available,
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
export const isActive = (t: Task) => t.verify.shipment === 'unreported'
export function status(t: Task) {
  if (!isActive(t)) return label(t.verify.shipment)
  if (Number(t.verify.incidents)) return 'Incident'
  if (Number(t.verify.approvals)) return 'In review'
  if (t.verify.readiness === 'verified') return 'Verified'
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
    case 'record':
      return a.args.join(' · ')
    case 'resume':
      return 'Task reopened'
    default:
      return 'Request #' + a.id + ' · ' + a.reason
  }
}
export const kind = (a: Action) => a.kind?.replace(/^proof_/, '') || a.op
export function catalog(data: Workspace) {
  const map = new Map<string, Pack>()
  for (const p of data.tasks.flatMap((t) => t.skills)) if (!map.has(p.name)) map.set(p.name, p)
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
  ].includes(s.toLowerCase())
    ? 'teal'
    : [
          'pending',
          'in review',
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
      {label(value)}
    </span>
  )
}
export function Mark({ name, size = 34 }: { name: string; size?: number }) {
  const keys = ['code-review', 'research', 'copywriting', 'accessibility', 'analytics', 'design-audit']
  const idx = keys.includes(name)
    ? keys.indexOf(name)
    : [...name].reduce((n, c) => n + c.charCodeAt(0), 0) % 8
  const Icon = [Terminal, BookOpen, PenLine, ScanEye, ChartColumn, Layers, Braces, Component][idx]
  return (
    <span
      style={{ width: size, height: size }}
      className={'mark ' + ['blue', 'purple', 'teal', 'orange', 'sky', 'pink', 'teal', 'purple'][idx]}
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
  const { selected, setSelected } = useCenter()
  return (
    <select
      aria-label="Select task"
      className="task-select"
      value={selected}
      onChange={(e) => setSelected(e.target.value)}
    >
      {tasks.map((t) => (
        <option key={t.spec.id} value={t.spec.id}>
          {t.spec.goal} · {t.spec.id}
        </option>
      ))}
    </select>
  )
}
export function Field({ name, children, hint }: { name: string; children: ReactNode; hint?: string }) {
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
export function Overlay({
  name,
  children,
  wide = false,
}: {
  name: string
  children: ReactNode
  wide?: boolean
}) {
  const { close: exit } = useCenter()
  function close() {
    if (!ref.current?.querySelector('form[aria-busy=true]')) exit()
  }
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    el.querySelector<HTMLElement>('input:not([disabled]),textarea,select')?.focus({
      preventScroll: true,
    })
    return () => el.close()
  }, [])
  return (
    <dialog
      aria-labelledby="modalTitle"
      className={wide ? 'wide' : ''}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialogframe">
        <header>
          <h2 id="modalTitle">{name}</h2>
          <button aria-label="Close" className="icon" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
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
