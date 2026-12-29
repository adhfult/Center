import { ProfilePanel } from './Insight'
import { actual, pool, checkProblems } from './core'
import { useMemo, useState } from 'react'
import {
  ArrowUpRight,
  ArrowRight,
  ChevronRight,
  Blocks,
  Layers3,
  Inbox,
  Timer,
  Wallet,
  AlertTriangle,
  FileCheck2,
} from 'lucide-react'
import {
  Task,
  Row,
  Action,
  useCenter,
  latest,
  isActive,
  status,
  statusLabel,
  Mark,
  ago,
  useRefreshClock,
  Status,
  ActionMark,
  Empty,
  money,
  sum,
  label,
} from './core'

export const activeTasks = (tasks: Task[]) =>
  tasks.filter(isActive).sort((a, b) => latest(b) - latest(a))
export const agents = (tasks: Task[]) => [
  ...new Set(tasks.flatMap((t) => t.skills.map((s) => s.name))),
]
const waiting = (rows: Row[]) =>
  rows.filter((r) => r.need === 'approval').sort((a, b) => b.since - a.since)

function dates(days: number) {
  return Array.from({ length: days }, (_, i) => {
    const d = new Date()
    d.setDate(d.getDate() - days + i + 1)
    d.setHours(23, 59, 59, 999)
    return d
  })
}
function cash(a: Action) {
  if (a.op === 'settle') return BigInt(a.actual_cents)
  if (a.op === 'record' && ['resolve', 'refund', 'loss'].includes(a.kind))
    return (a.kind === 'refund' ? -1n : 1n) * BigInt(a.args[1])
  return 0n
}
function spendSeries(tasks: Task[], days: number) {
  const totals = new Map<string, bigint>()
  for (const e of tasks.flatMap((t) => t.history)) {
    const key = new Date(e.unix_seconds * 1000).toDateString()
    totals.set(key, (totals.get(key) || 0n) + cash(e.action))
  }
  const formatter = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
  return dates(days).map((d) => ({
    label: formatter.format(d),
    amount: totals.get(d.toDateString()) || 0n,
  }))
}
function smooth(points: number[][]) {
  let d = 'M' + points[0].join(' ')
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1],
      [nx, ny] = points[i],
      prev = points[i - 2]?.[1] ?? y,
      next = points[i + 1]?.[1] ?? ny
    const dx = (nx - x) / 3
    const slope = (a: number, b: number) => (a * b <= 0 ? 0 : (2 * a * b) / (a + b))
    d +=
      ' C' +
      [
        x + dx,
        y + slope(y - prev, ny - y) / 3,
        nx - dx,
        ny - slope(ny - y, next - ny) / 3,
        nx,
        ny,
      ].join(' ')
  }
  return d
}
function SpendChart() {
  const { data } = useCenter()
  const [days, setDays] = useState(30),
    [hover, setHover] = useState<number | null>(null)
  const values = useMemo(
    () => spendSeries(data.tasks, days),
    [data.tasks, days, new Date().toDateString()],
  )
  const amounts = values.map((v) => Number(v.amount) / 100)
  const span = Math.max(1, Math.max(...amounts) - Math.min(0, ...amounts))
  const unit = 10 ** Math.floor(Math.log10(span / 4))
  const step = [1, 2, 2.5, 5, 10].find((x) => unit * x >= span / 4)! * unit
  const floor = Math.floor(Math.min(0, ...amounts) / step) * step
  const high = Math.max(step, Math.ceil(Math.max(...amounts) / step) * step)
  const ticks = Array.from(
    { length: Math.round((high - floor) / step) + 1 },
    (_, i) => high - i * step,
  )
  const coords = amounts.map((v, i) => [
    (i * 600) / (days - 1),
    ((high - v) / (high - floor)) * 178,
  ])
  const curve = smooth(coords)
  const active = hover != null && hover < days ? hover : days - 1
  const px = (active / (days - 1)) * 100,
    py = (coords[active][1] / 178) * 100
  const amount = sum(values.map((v) => v.amount))
  return (
    <section className="panel spend">
      <div className="panelHead">
        <h2>Spend over time</h2>
        <select
          className="compact"
          aria-label="Spend period"
          value={days}
          onChange={(e) => {
            setDays(+e.target.value)
            setHover(null)
          }}
        >
          {[7, 14, 30, 90].map((n) => (
            <option key={n} value={n}>
              Last {n} days
            </option>
          ))}
        </select>
      </div>
      <div className="chartCaption">
        <b>{money(amount)}</b>
        <span>Net spend</span>
      </div>
      <div className="plotwrap">
        <div
          className="plot"
          role="slider"
          aria-label="Daily net spend, use arrow keys to explore"
          tabIndex={0}
          aria-valuemin={1}
          aria-valuemax={days}
          aria-valuenow={active + 1}
          aria-valuetext={values[active].label + ' ' + money(values[active].amount)}
          onKeyDown={(e) => {
            if (['ArrowRight', 'ArrowLeft'].includes(e.key)) {
              e.preventDefault()
              setHover(Math.max(0, Math.min(days - 1, active + (e.key === 'ArrowLeft' ? -1 : 1))))
            }
          }}
          onFocus={() => setHover(active)}
          onBlur={() => setHover(null)}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            setHover(
              Math.max(
                0,
                Math.min(days - 1, Math.round(((e.clientX - r.left) / r.width) * (days - 1))),
              ),
            )
          }}
          onPointerLeave={() => setHover(null)}
        >
          {ticks.map((v, i) => (
            <div className="gridline" key={i} style={{ top: (i / (ticks.length - 1)) * 100 + '%' }}>
              <span>
                {v < 0 ? '−' : ''}$
                {Math.abs(v).toLocaleString('en-US', {
                  notation: 'compact',
                  maximumFractionDigits: 2,
                })}
              </span>
            </div>
          ))}
          <svg className="area" viewBox="0 0 600 178" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="currentColor" stopOpacity=".24" />
                <stop offset="100%" stopColor="currentColor" stopOpacity=".018" />
              </linearGradient>
            </defs>
            <path d={curve + ' L600 178 L0 178 Z'} fill="url(#sky)" />
            <path
              d={curve}
              vectorEffect="non-scaling-stroke"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.7"
              strokeLinecap="round"
            />
          </svg>
          {hover !== null && (
            <>
              <div className="cross" style={{ left: px + '%' }} />
              <div
                className="tooltip"
                style={{ left: 'clamp(45px,' + px + '%,100% - 45px)', top: py + '%' }}
              >
                {values[active].label} · {money(values[active].amount)}
              </div>
            </>
          )}
          <div className="plotpoint" style={{ left: px + '%', top: py + '%' }} />
          {Array.from({ length: days === 7 ? 7 : 6 }, (_, i) =>
            Math.round((i * (days - 1)) / (days === 7 ? 6 : 5)),
          ).map((i, n) => (
            <span
              key={i}
              className={'xlabel tick' + n}
              style={{ left: (i / (days - 1)) * 100 + '%' }}
            >
              {values[i].label}
            </span>
          ))}
        </div>
      </div>
    </section>
  )
}
function Ring() {
  const { data, go } = useCenter(),
    ts = data.tasks
  const groups = [
    ['Open', 'var(--blue)'],
    ['Awaiting approval', 'var(--orange)'],
    ['Ready to close', 'var(--purple)'],
    ['Shipped', 'var(--teal)'],
    ['Parked', 'var(--subtle)'],
    ['Killed', 'var(--rose)'],
  ]
  const parts = groups.map(([name, color]) => ({
    name,
    color,
    qty: ts.filter((t) => {
      const phase = status(t)
      return (
        (isActive(t) && !['Ready to close', 'Awaiting approval'].includes(phase)
          ? 'Open'
          : phase) === name
      )
    }).length,
  }))
  let offset = 0
  return (
    <section className="panel ringbox">
      <div className="panelHead">
        <h2>Task status</h2>
        <button
          className="icon small"
          aria-label="Open task board"
          onClick={() => go('Task board')}
        >
          <ArrowUpRight />
        </button>
      </div>
      <div className="ringContent">
        <div className="ring">
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle cx={60} cy={60} r={50} fill="none" stroke="var(--line)" strokeWidth={12} />
            {parts
              .filter((p) => p.qty)
              .map((p) => {
                const arc = (p.qty / Math.max(1, ts.length)) * 100,
                  start = offset
                offset += arc
                return (
                  <circle
                    key={p.name}
                    cx={60}
                    cy={60}
                    r={50}
                    fill="none"
                    stroke={p.color}
                    strokeWidth={13}
                    pathLength={100}
                    transform="rotate(-90 60 60)"
                    strokeDasharray={Math.max(0.1, arc - (arc === 100 ? 0 : 0.85)) + ' 100'}
                    strokeDashoffset={-start}
                  />
                )
              })}
          </svg>
          <div>
            <strong>{ts.length}</strong>
            <span>Total tasks</span>
          </div>
        </div>
        <div className="legend">
          {parts.map((p) => (
            <div key={p.name}>
              <i style={{ background: p.color }} />
              {statusLabel(p.name)}
              <b>{p.qty}</b>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
function Elapsed({ since }: { since: number }) {
  useRefreshClock()
  return <small>{ago(since)}</small>
}

export function RowButton({ row: r }: { row: Row }) {
  const { data, open, taskName } = useCenter(),
    t = data.tasks.find((t) => t.spec.id === r.task)!
  const req = t.history[r.event - 1].action
  if (req.op !== 'request') return <p>Request unavailable. Refresh to try again.</p>
  const type = r.need === 'approval' ? req.permission : r.need
  return (
    <button
      className="queueitem plain"
      onClick={() => open({ kind: r.need === 'approval' ? 'review' : 'money', row: r, task: t })}
    >
      <ActionMark permission={type} />
      <span className="truncate">
        <strong>
          {type === 'settlement'
            ? 'Confirm final cost'
            : type === 'incident'
              ? 'Review overrun'
              : label(type)}{' '}
          {r.need === 'approval'
            ? req.permission === 'spend'
              ? 'request'
              : req.permission === 'write'
                ? 'file'
                : req.permission === 'publish'
                  ? 'content'
                  : 'request'
            : ''}
        </strong>
        <small>{taskName(t)}</small>
      </span>
      <span className="end">
        <b>{money(r.ceiling_cents)}</b>
        <Elapsed since={r.since} />
      </span>
      <ChevronRight size={15} />
    </button>
  )
}
export function TaskRow({ t }: { t: Task }) {
  const { open, taskName, skillName } = useCenter()
  return (
    <button className="taskrow plain" onClick={() => open({ kind: 'task', task: t })}>
      <div className="person">
        <Mark name={t.skills[0].name} />
        <span className="truncate">
          <strong>{taskName(t)}</strong>
          <small>{skillName(t.skills[0].name)}</small>
        </span>
      </div>
      <Status value={status(t)} />
      <span className="rowcost">{money(actual(t))}</span>
      <ChevronRight size={16} />
    </button>
  )
}
function Spark({ values, color }: { values: number[]; color: string }) {
  const lo = Math.min(...values),
    range = Math.max(1, Math.max(...values) - lo)
  const path = smooth(
    values.map((v, i) => [(i / (values.length - 1)) * 92, 31 - (27 * (v - lo)) / range]),
  )
  return (
    <svg
      className="spark"
      viewBox="0 0 92 38"
      aria-hidden="true"
      style={{ color: 'var(--' + color + ')' }}
    >
      <defs>
        <linearGradient id={'spark' + color} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".2" />
          <stop offset="1" stopColor="currentColor" stopOpacity=".01" />
        </linearGradient>
      </defs>
      <path fill={'url(#spark' + color + ')'} d={path + ' L92 38 L0 38 Z'} />
      <path d={path} stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" />
    </svg>
  )
}
import { Rows } from './WorkspaceTools'
import { PlanAlerts } from './Planning'

import { BudgetPlanner } from './BudgetPlanner'
export function missingChecks(tasks: Task[]) {
  return tasks.filter((t) =>
    t.verify.criteria.some((c) => ['missing', 'reported', 'legacy_report'].includes(c.status)),
  )
}
export { checkProblems } from './core'
function Attention() {
  const { data, go, taskName } = useCenter()
  const [selected, choose] = useState('')
  const missing = missingChecks(data.tasks)
  const issues = checkProblems(data.tasks)
  const groups = [
    { need: 'approval', name: 'Approvals', Icon: Inbox },
    { need: 'settlement', name: 'Held funds', Icon: Timer },
    { need: 'incident', name: 'Overruns', Icon: AlertTriangle },
    { need: 'missing', name: 'Needs a test', Icon: FileCheck2 },
    { need: 'check', name: 'Failed or outdated', Icon: FileCheck2 },
  ].map((group) => ({ ...group, rows: data.inbox.rows.filter((r) => r.need === group.need) }))
  const active = groups.find((g) => g.need === selected)
  return (
    <section className="panel attention">
      <div className="attentionHead">
        <h2>{data.inbox.incomplete ? 'Incomplete queue' : 'Needs your attention'}</h2>
        <div className="attentionGroups">
          {groups.map(({ need, name, Icon, rows }) => {
            const count =
              need === 'check' ? issues.length : need === 'missing' ? missing.length : rows.length
            return (
              <button
                className="plain"
                key={need}
                aria-expanded={selected === need}
                disabled={!count}
                onClick={() => choose(selected === need ? '' : need)}
              >
                <Icon size={16} />
                {name}
                <b>{count}</b>
              </button>
            )
          })}
        </div>
      </div>
      {active &&
        (selected === 'check' || selected === 'missing' ? (
          <Rows identity={selected} items={selected === 'missing' ? missing : issues}>
            {(t) => (
              <button
                key={t.spec.id}
                className="plain queueitem"
                onClick={() => go('Evidence', t.spec.id)}
              >
                <ActionMark permission="incident" />
                <span className="truncate">
                  <strong>{taskName(t)}</strong>
                  <small>
                    {selected === 'missing'
                      ? 'Run outstanding tests'
                      : t.verify.objections.some((o) => !o.resolution)
                        ? 'Resolve an open problem'
                        : t.verify.criteria.some((c) => c.status.startsWith('stale_'))
                          ? 'Source or draft changed'
                          : 'Review failed or conflicting checks'}
                  </small>
                </span>
                <b>See evidence</b>
                <ChevronRight size={16} />
              </button>
            )}
          </Rows>
        ) : (
          <Rows identity={selected} items={active.rows}>
            {(r) => <RowButton key={r.task + ':' + r.event} row={r} />}
          </Rows>
        ))}
    </section>
  )
}

export function Overview() {
  const [charts, showCharts] = useState(() => {
    try {
      return localStorage.getItem('center-charts') !== 'hidden'
    } catch {
      return true
    }
  })
  const { data, go, open } = useCenter(),
    tasks = activeTasks(data.tasks),
    packs = agents(tasks),
    queue = waiting(data.inbox.rows)
  const totals = sum(data.tasks.map((t) => actual(t))),
    held = sum(data.tasks.map((t) => t.held))
  const grouped = new Set(data.groups.flatMap((g) => g.members))
  const byId = new Map(data.tasks.map((t) => [t.spec.id, t]))
  const pools = data.groups.map((g) =>
    pool(
      g.members.flatMap((id) => byId.get(id) ?? []),
      g.cap,
    ),
  )
  const free =
    sum(data.tasks.filter((t) => !grouped.has(t.spec.id)).map((t) => t.available)) +
    sum(pools.map((p) => p.free))
  const caps = new Map(data.tasks.map((t) => [t.spec.id, BigInt(t.spec.budget_cents)]))
  const cap =
    sum(data.tasks.filter((t) => !grouped.has(t.spec.id)).map((t) => t.spec.budget_cents)) +
    data.groups.reduce((total, g) => {
      const children = sum(g.members.map((id) => caps.get(id) ?? 0n))
      return total + (BigInt(g.cap) < children ? BigInt(g.cap) : children)
    }, 0n)
  const series = useMemo(() => {
    const buckets = new Map(
      dates(14).map((d) => [
        d.toDateString(),
        { tasks: new Set<string>(), packs: new Set<string>(), pending: 0, amount: 0n },
      ]),
    )
    for (const t of data.tasks)
      for (const e of t.history) {
        const bucket = buckets.get(new Date(e.unix_seconds * 1000).toDateString())
        if (!bucket) continue
        bucket.tasks.add(t.spec.id)
        if (e.action.skill) bucket.packs.add(e.action.skill)
        if (e.action.op === 'request' && e.verdict === 'pending') bucket.pending++
        bucket.amount += cash(e.action)
      }
    return Array.from(buckets.values())
  }, [data.tasks, new Date().toDateString()])
  const cards = [
    {
      name: 'Active tasks',
      value: tasks.length,
      sub: data.tasks.length + ' total tasks',
      color: 'blue',
      Icon: Layers3,
      click: () => go('Task board'),
      values: series.map((es) => es.tasks.size),
      desc: 'Tasks with activity per day',
    },
    {
      name: 'Assigned skills',
      value: packs.length,
      sub: 'On active tasks',
      color: 'teal',
      Icon: Blocks,
      click: () => open({ kind: 'agents' }),
      values: series.map((es) => es.packs.size),
      desc: 'Skills with requests per day',
    },
    {
      name: 'Pending approvals',
      value: queue.length,
      sub: data.inbox.incomplete
        ? 'Partial count'
        : queue.length
          ? 'Needs review'
          : 'All caught up',
      color: 'orange',
      Icon: Inbox,
      click: () => go('Approvals'),
      values: series.map((es) => es.pending),
      desc: 'Review requests per day',
    },
    {
      name: 'Total spend',
      value: money(totals),
      sub: data.inbox.incomplete ? 'Totals incomplete' : 'of ' + money(cap) + ' budgeted',
      color: 'purple',
      Icon: Wallet,
      click: () => go('Analytics'),
      values: series.map((es) => Number(es.amount)),
      desc: 'Net spend per day',
    },
  ]
  return (
    <>
      <div className="metrics">
        {cards.map((c) => (
          <button
            key={c.name}
            className="panel metric"
            onClick={c.click}
            title={c.desc + ' · past 14 days'}
          >
            <span className="metriclabel">
              <span className={'mark ' + c.color}>
                <c.Icon size={18} />
              </span>
              {c.name}
            </span>
            <span className={'metricnum' + (String(c.value).length > 8 ? ' long' : '')}>
              {c.value}
            </span>
            <small>{c.sub}</small>
            <Spark values={c.values} color={c.color} />
          </button>
        ))}
      </div>
      {data.tasks.length > 0 && <Attention />}
      {data.groups.length > 0 && !data.inbox.incomplete && (
        <details className="panel budget-detail">
          <summary>
            Shared budgets · Workspace total · {money(free)} available · {money(held)} reserved
          </summary>
          {data.groups.map((g, i) => {
            const balance = pools[i]
            return (
              <p key={g.name}>
                <strong>{g.name}</strong> · {g.members.length} tasks · {money(balance.free)}{' '}
                available of {money(g.cap)} shared limit {balance.frozen && ' · Paid work paused'}
                {balance.room < 0n && ' · ' + money(-balance.room) + ' deficit'}
                {!g.enrolled_at && ' · Migrate before authorizing new costs'}
              </p>
            )
          })}
        </details>
      )}
      <PlanAlerts />
      <div className="actions">
        <button
          className="link"
          aria-expanded={charts}
          onClick={() => {
            showCharts(!charts)
            try {
              localStorage.setItem('center-charts', charts ? 'hidden' : 'shown')
            } catch {
              /* Session only */
            }
          }}
        >
          {charts ? 'Hide charts' : 'Show charts'}
        </button>
        <button className="link" onClick={() => go('Today')}>
          Daily briefing <ArrowRight />
        </button>
      </div>
      <div className="mainGrid">
        {charts && <SpendChart />}
        {charts && <Ring />}
        <section className="panel taskbox">
          <div className="panelHead">
            <h2>Active tasks</h2>
            <button className="link" onClick={() => go('Task board')}>
              View board <ArrowRight />
            </button>
          </div>
          {tasks.length ? (
            <>
              <div className="taskrow colhead">
                <span>Task / Skill</span>
                <span>Status</span>
                <span className="rowcost">Spend</span>
                <span />
              </div>
              {tasks.slice(0, 6).map((t) => (
                <TaskRow key={t.spec.id} t={t} />
              ))}
            </>
          ) : (
            <Empty
              heading={data.inbox.incomplete ? 'Active tasks unknown' : 'No active tasks'}
              detail="Set a goal, a budget and the allowed tools."
              action="New task"
              onClick={() => open({ kind: 'create' })}
            />
          )}
        </section>
        <section className="panel queuebox">
          <div className="panelHead">
            <h2>
              Approval inbox <span className="counter">{queue.length}</span>
            </h2>
            <button className="link" onClick={() => go('Approvals')}>
              View all <ArrowRight />
            </button>
          </div>
          {queue.length ? (
            queue.slice(0, 5).map((r) => <RowButton key={r.task + ':' + r.event} row={r} />)
          ) : data.inbox.incomplete ? (
            <Empty heading="Incomplete queue" detail="Check the invalid records." />
          ) : (
            <Empty
              heading="All caught up"
              detail="New requests that need a decision will appear here."
            />
          )}
          <button
            className="plain settle"
            onClick={() => {
              location.hash = 'approvals/reserved'
            }}
          >
            <Timer size={16} />{' '}
            {data.inbox.incomplete
              ? 'Reservations unknown'
              : sum(data.tasks.map((t) => t.held)) > 0n
                ? money(sum(data.tasks.map((t) => t.held))) + ' reserved across tasks'
                : 'No funds reserved'}
            <ArrowRight size={15} />
          </button>
        </section>
      </div>
    </>
  )
}
export function Analytics() {
  const { data, open, taskName, skillName } = useCenter()
  const [checkpoint, setCheckpoint] = useState('ship')
  const [cohort, chooseCohort] = useState('')
  const allShipped = data.tasks.filter((t) => status(t) === 'Shipped')
  const shipped = allShipped.filter((t) => !cohort || t.skills.some((p) => p.name === cohort))
  const bySkill = new Map<string, bigint>()
  for (const t of data.tasks)
    for (const { action: a } of t.history) {
      const value = cash(a)
      if (!value) continue
      const id = a.op === 'settle' ? a.id : Number(a.args?.[0])
      const request = t.history[id - 1]?.action
      const name = request?.op === 'request' ? request.skill : 'Unassigned'
      bySkill.set(name, (bySkill.get(name) || 0n) + value)
    }
  const rows = shipped
    .map((t) => {
      const h = t.history.map((e) => e.action).reverse()
      const index = h.findIndex(
        (a) =>
          (a.kind === 'observe' && (checkpoint === 'latest' || a.args?.[0] === checkpoint)) ||
          (a.op === 'outcome' &&
            a.status === 'shipped' &&
            (checkpoint === 'ship' || checkpoint === 'latest')),
      )
      const obs = h[index]?.args,
        o = h.find((a) => a.op === 'outcome')!
      const revenue = BigInt(obs?.[1] ?? o.revenue_cents),
        cost = BigInt(actual(t)) + BigInt(obs?.[2] ?? 0)
      return {
        t,
        revenue,
        cost,
        net: revenue - cost,
        event: h.length - index,
        point: obs?.[0] ?? 'ship',
        stars: obs?.[5] ?? o.stars,
        m: obs ? obs[3] : o.minutes ? String(o.minutes) : '?',
        feedback: obs?.[6] ?? o.feedback,
      }
    })
    .filter((r) => checkpoint === 'latest' || r.point === checkpoint)
  const time = rows.filter((r) => r.m !== '?'),
    mins = sum(time.map((r) => r.m)),
    net = sum(time.map((r) => r.net))
  const rate = (n: bigint, m: bigint) =>
    m ? money((n * 60n + (n < 0n ? -1n : 1n) * (m / 2n)) / m) : '—'
  const cards = [
    ['Revenue', money(sum(rows.map((r) => r.revenue)))],
    ['Net · shipped', money(sum(rows.map((r) => r.net)))],
    ['Net per hour', rate(net, mins)],
    ['Results recorded', rows.length + ' / ' + shipped.length],
  ]
  return (
    <>
      <section className="panel workStack briefing">
        <h2>Agent performance</h2>
        <ProfilePanel />
      </section>
      <div className="between checkpoint">
        <label>
          Shipped tasks using
          <select value={cohort} onChange={(e) => chooseCohort(e.target.value)}>
            <option value="">All skills</option>
            {Array.from(new Set(allShipped.flatMap((t) => t.skills.map((p) => p.name))))
              .sort()
              .map((n) => (
                <option value={n} key={n}>
                  {skillName(n)}
                </option>
              ))}
          </select>
        </label>
        <label>
          Compare results
          <select
            aria-label="Compare results"
            value={checkpoint}
            onChange={(e) => setCheckpoint(e.target.value)}
          >
            <option value="ship">At shipment</option>
            <option value="7d">After 7 days</option>
            <option value="30d">After 30 days</option>
            <option value="latest">Latest for each task</option>
          </select>
        </label>
        <small>
          {time.length} of {rows.length} results include time · {String(mins)} minutes measured
        </small>
      </div>
      <div className="metrics">
        {cards.map(([k, v]) => (
          <div className="panel metric" key={k}>
            <span className="metriclabel">{k}</span>
            <b className="metricnum">{v}</b>
          </div>
        ))}
      </div>
      <div className="mainGrid">
        <SpendChart />
        <section className="panel">
          <div className="panelHead">
            <h2>Spend by skill</h2>
          </div>
          <div className="skillbars">
            {!bySkill.size && <p>No costs recorded yet.</p>}
            {Array.from(bySkill, ([p, n]) => ({ p, n }))
              .sort((a, b) => Number(b.n - a.n))
              .map(({ p, n }) => (
                <div key={p}>
                  <span>{skillName(p)}</span>
                  <b>{money(n)}</b>
                  <progress
                    value={Number(n)}
                    max={Number(sum(data.tasks.map((t) => actual(t)))) || 1}
                  />
                </div>
              ))}
          </div>
        </section>
      </div>
      <section className="panel">
        <div className="panelHead">
          <h2>Shipped tasks</h2>
          <small>{shipped.length - rows.length} missing results</small>
        </div>
        {rows.length ? (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  {[
                    'Task',
                    'When',
                    'Revenue',
                    'Cost',
                    'Minutes',
                    'Net / hr',
                    'Stars',
                    'Feedback',
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.t.spec.id}>
                    <td>
                      <button className="link" onClick={() => open({ kind: 'task', task: r.t })}>
                        {taskName(r.t)}
                      </button>
                    </td>
                    <td>
                      {r.point === 'ship' ? 'Shipment' : r.point === '7d' ? '7 days' : '30 days'} ·
                      #{r.event}
                    </td>
                    <td>{money(r.revenue)}</td>
                    <td>{money(r.cost)}</td>
                    <td>{r.m === '?' ? 'Unknown' : r.m}</td>
                    <td>{rate(r.net, r.m === '?' ? 0n : BigInt(r.m))}</td>
                    <td>{Number(r.stars) > 5 ? 'Older rating outside scale' : r.stars + ' / 5'}</td>
                    <td>{r.feedback}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            heading={shipped.length ? 'No results for this period' : 'No outcomes yet'}
            detail={
              shipped.length
                ? 'Choose another period or open a shipped task to add a follow-up.'
                : 'Record a shipped outcome from a task to calculate returns.'
            }
          />
        )}
      </section>
      <BudgetPlanner />

      <p className="muted">
        Results include direct costs. Hourly returns use only tasks with recorded time. Spend charts
        cover all tasks and assign costs and refunds to the skill that requested the work.
      </p>
    </>
  )
}
