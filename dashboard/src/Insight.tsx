import { Critique } from './Critique'
import { useState } from 'react'
import {
  actual,
  checkProblems,
  date,
  describe,
  Field,
  isActive,
  kind,
  money,
  recordName,
  roleNames,
  sum,
  Task,
  testDescription,
  useCenter,
} from './core'
import { lookup } from './Planning'
import { Rows } from './WorkspaceTools'
import './insight.css'

// Count a closed task once. A request label alone is not evidence of model use.
export function profiles(tasks: Task[], skill: string, version = '') {
  const groups = new Map<string, Task[]>()
  for (const t of tasks) {
    if (!t.skills.some((s) => s.name === skill && (s.metadata?.version || '') === version)) continue
    if (isActive(t) || t.work.unavailable || t.held !== '0' || Number(t.verify.incidents)) continue
    const used = new Set<string>()
    let usedSkill = false
    const approved = new Set(
      t.history.flatMap((e) =>
        e.action.op === 'approve' && e.verdict === 'allowed' ? [e.action.id] : [],
      ),
    )
    for (const [i, e] of t.history.entries()) {
      const a = e.action
      if (a.op === 'request' && (e.verdict === 'allowed' || approved.has(i + 1))) {
        used.add(t.spec.routes[a.role])
        if (a.skill === skill) usedSkill = true
      }
    }
    if (used.size !== 1 || !usedSkill) continue
    const name = [...used][0]
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name)!.push(t)
  }
  return [...groups]
    .map(([name, rows]) => {
      const costs = rows.map(actual).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      const n = rows.length
      const stars = rows.flatMap((t) => {
        const a = t.history.findLast((e) => e.action.op === 'outcome')?.action
        return a?.stars ? [a.stars] : []
      })
      return {
        name,
        rows,
        n,
        verified: rows.filter((t) => t.work.complete).length,
        stars: stars.length ? (stars.reduce((a, b) => a + b, 0) / stars.length).toFixed(1) : '—',
        median: (costs[Math.floor(n / 2)] + costs[Math.floor((n - 1) / 2)] + 1n) / 2n,
      }
    })
    .sort(
      (a, b) =>
        b.verified * a.n - a.verified * b.n ||
        (a.median < b.median ? -1 : a.median > b.median ? 1 : 0),
    )
}

export function ProfilePanel({ task }: { task?: Task }) {
  const { data, open, go, taskName } = useCenter()
  const skills = new Map<string, [string, string]>()
  for (const t of task ? [task] : data.tasks) {
    for (const pack of t.skills) {
      const pair: [string, string] = [pack.name, pack.metadata?.version || '']
      skills.set(JSON.stringify(pair), pair)
    }
  }
  const [choice, set] = useState('')
  const selection = skills.has(choice) ? choice : (skills.keys().next().value ?? '')
  const [skill, version] = skills.get(selection) ?? ['', '']
  const groups = profiles(data.tasks, skill, version)
  const available = new Set(Object.values(task?.spec.routes || data.routes))
  const eligible = groups.filter((g) => g.n >= 3 && available.has(g.name))
  const [first, second] = eligible
  const leader =
    version && second && first.verified * second.n > second.verified * first.n && first.verified * 2 >= first.n
      ? first
      : undefined
  const spent = task ? actual(task) + BigInt(task.held) : 0n
  const preferred =
    leader && Object.entries(task?.spec.routes || data.routes).filter(([, v]) => v === leader.name)
  return (
    <div className="workStack">
      <Field name="Compare routes for skill">
        <select value={selection} onChange={(e) => set(e.target.value)}>
          {!skills.size && <option value="">Add a task first</option>}
          {[...skills].map(([key, [name, revision]]) => (
            <option key={key} value={key}>{name} · {revision || 'Version unknown'}</option>
          ))}
        </select>
      </Field>
      <p>
        {skill && !version ? (
          'History only. Add a skill version to new work for recommendations and estimates.'
        ) : leader ? (
          <>
            Consider <strong>{leader.name}</strong> for{' '}
            {preferred?.map(([k]) => roleNames[k as keyof typeof roleNames]).join(' or ')}. It has
            the highest verified delivery share among eligible routes.
          </>
        ) : (
          'No clear preference yet. Compare two assigned routes with three or more outcomes each. The leader needs at least half verified and a clear lead.'
        )}
      </p>
      <small>
        One authorized route per closed task, grouped by skill name and version. Counts include
        stopped work. Labels cannot prove who did the work. This suggestion changes no settings.
      </small>
      {!groups.length && <p>Record outcomes for tasks using one route to build a comparison.</p>}
      <Rows items={groups} identity={selection}>
        {(g) => (
          <details key={g.name} className="insightRow">
            <summary>
              {g.name} · {g.verified}/{g.n} verified · {money(g.median)} median cost
            </summary>
            <p>
              {g.stars} mean reported stars ·{' '}
              {available.has(g.name)
                ? g.n >= 3
                  ? 'Enough examples'
                  : 'Small sample'
                : 'Unassigned here'}
            </p>
            {task && version && g.n >= 3 && (
              <p>
                Estimated additional cost {money(g.median > spent ? g.median - spent : 0n)} after
                current spend and holds.
                {g.median > spent + BigInt(task.available) &&
                  ' The median exceeds the remaining budget.'}
              </p>
            )}
            <Rows items={g.rows}>
              {(t) => (
                <button
                  key={t.spec.id}
                  className="workLink plain"
                  onClick={() => open({ kind: 'task', task: t })}
                >
                  {taskName(t)} · {money(actual(t))} ·{' '}
                  {t.work.complete ? 'verified' : t.verify.shipment}
                </button>
              )}
            </Rows>
          </details>
        )}
      </Rows>
      <button className="link" onClick={() => go('Experiments')}>
        Compare on matched examples
      </button>
    </div>
  )
}

export function Replay({ t }: { t: Task }) {
  const [index, set] = useState(0)
  const e = t.history[index]
  if (!e) return null
  const a = e.action
  const source = a.id && t.history[a.id - 1]?.action
  return (
    <details className="insightRow">
      <summary>Replay task · {t.history.length} events</summary>
      <small>Original records in order. Replaying never runs an action.</small>
      <Field name="History position">
        <input
          type="range"
          min="1"
          max={t.history.length}
          value={index + 1}
          onChange={(e) => set(Number(e.target.value) - 1)}
        />
      </Field>
      <div className="between">
        <button disabled={!index} onClick={() => set(index - 1)}>
          Previous event
        </button>
        <button disabled={index === t.history.length - 1} onClick={() => set(index + 1)}>
          Next event
        </button>
      </div>
      <div aria-live="polite">
        <h3>
          #{index + 1} · {recordName(kind(a))}
        </h3>
        <small>
          {date(e.unix_seconds)} · {e.receipt?.rule.replaceAll('_', ' ') || 'Legacy record'}
        </small>
        {source && (
          <p>
            Related request #{a.id} · {describe(source)}
          </p>
        )}
        <p>{describe(a)}</p>
        {e.verdict && <strong>{e.verdict}</strong>}
      </div>
    </details>
  )
}

// Match the complete set of versioned skills. Unknown revisions have no forecast.
// This estimates future costs only. Shared balances remain a native decision.
export function forecast(tasks: Task[]) {
  const key = (t: Task) => {
    if (!t.skills.length || t.skills.some((p) => !p.metadata?.version)) return
    return JSON.stringify(t.skills.map((p) => JSON.stringify([p.name, p.metadata!.version])).sort())
  }
  const history = new Map<string, bigint[]>()
  for (const t of tasks) {
    if (!t.work.complete || t.held !== '0' || Number(t.verify.incidents)) continue
    const k = key(t)
    if (!k) continue
    if (!history.has(k)) history.set(k, [])
    history.get(k)!.push(actual(t))
  }
  const typical = new Map<string, bigint>()
  for (const [k, values] of history) {
    if (values.length < 3) continue
    values.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    typical.set(
      k,
      (values[Math.floor(values.length / 2)] + values[Math.floor((values.length - 1) / 2)] + 1n) /
        2n,
    )
  }
  return (t: Task) => {
    const k = key(t)
    if (!k) return
    const estimate = typical.get(k)
    if (estimate === undefined || !isActive(t) || t.work.unavailable || Number(t.verify.incidents))
      return
    const remaining = estimate - actual(t) - BigInt(t.held)
    return remaining > 0n ? remaining : 0n
  }
}

export function ProjectForecast() {
  const { data } = useCenter()
  const estimate = forecast(data.tasks)
  const groups = new Map<string, { active: number; covered: number; cost: bigint }>()
  for (const task of data.tasks.filter(isActive)) {
    const name = lookup(data.planning.plan, task.spec.id)?.project || ''
    const group = groups.get(name) || { active: 0, covered: 0, cost: 0n }
    group.active++
    const value = estimate(task)
    if (value !== undefined) {
      group.covered++
      group.cost += value
    }
    groups.set(name, group)
  }
  return (
    <details className="insightRow">
      <summary>Forecast remaining project costs</summary>
      <p>
        Median spend on at least three verified deliveries with the same skills and versions, less spend and
        holds. Unknown versions, limited history and unresolved charges leave gaps. A change in
        prices can make older costs misleading. Estimates cannot authorize spend.
      </p>
      {!groups.size && <p>Open a task to see a project forecast.</p>}
      <Rows items={[...groups]}>
        {([name, g]) => (
          <p key={name}>
            <strong>{name || 'No project assigned'}</strong> ·{' '}
            {g.covered ? money(g.cost) + ' additional' : 'Estimate unavailable'} · {g.covered} of{' '}
            {g.active} active tasks covered
          </p>
        )}
      </Rows>
    </details>
  )
}

export function Briefing() {
  const { data, open, taskName } = useCenter()
  const midnight = new Date().setHours(0, 0, 0, 0) / 1000
  const changed = data.tasks.filter((t) => t.history.some((e) => e.unix_seconds >= midnight))
  const waiting = data.tasks.filter((t) => isActive(t) && t.work.waiting.length)
  const holds = sum(data.tasks.map((t) => t.held))
  const faults = new Map<string, Set<Task>>()
  for (const t of data.tasks) {
    function count(key: string) {
      if (!faults.has(key)) faults.set(key, new Set())
      faults.get(key)!.add(t)
    }
    for (const e of t.history) {
      if (
        e.action.op === 'request' &&
        ['forbidden', 'over_budget', 'denied'].includes(e.verdict || '')
      )
        count(e.verdict === 'over_budget' ? 'Over budget' : 'Denied request')
      if (e.action.op === 'reject') count('Rejected request')
    }
    if (t.verify.shipment === 'killed') count('Stopped work')
    if (t.verify.shipment === 'parked') count('Parked work')
    if (t.verify.shipment === 'shipped' && !t.work.complete) count('Unverified delivery')
    if (Number(t.verify.incidents) || BigInt(t.loss) > 0n) count('Cost overrun')
    if (checkProblems([t]).length) count('Evidence needs review')
  }
  const list = (rows: Task[]) => (
    <Rows items={rows}>
      {(t) => (
        <button
          key={t.spec.id}
          className="plain briefingTask"
          onClick={() => open({ kind: 'task', task: t })}
        >
          {taskName(t)} ·{' '}
          {t.work.waiting.length ? 'Waiting on ' + t.work.waiting.join(', ') : t.verify.readiness}
        </button>
      )}
    </Rows>
  )
  return (
    <section className="panel workStack briefing">
      <h2>Daily briefing</h2>
      <div className="briefCounts">
        <details>
          <summary>{changed.length} updated today</summary>
          {changed.length ? (
            list(changed)
          ) : (
            <p>New events will appear here after midnight local time.</p>
          )}
        </details>
        <details>
          <summary>{waiting.length} blocked by other tasks</summary>
          {waiting.length ? list(waiting) : <p>No active tasks are waiting on another delivery.</p>}
        </details>
        <span>{money(holds)} reserved</span>
      </div>
      <details>
        <summary>Recurring problems · {faults.size} categories</summary>
        <small>
          Current outcomes and checks, plus historical decisions. A task may appear in several
          groups.
        </small>
        {!faults.size && <p>No issues recorded. Review the queue for pending decisions.</p>}
        {[...faults]
          .sort((a, b) => b[1].size - a[1].size)
          .map(([reason, rows]) => (
            <details key={reason} className="insightRow">
              <summary>
                {reason} · {rows.size}
              </summary>
              {list([...rows])}
            </details>
          ))}
      </details>
    </section>
  )
}

export function Insight({ t }: { t: Task }) {
  const { data } = useCenter()
  const [details, set] = useState(false)
  const [message, note] = useState('')
  const plan = lookup(data.planning.plan, t.spec.id)
  const packet = [
    'Task ' + t.spec.id + ' · revision ' + t.history.length,
    'Available ' + money(t.available) + ' · held ' + money(t.held),
    'No authority is transferred. Check current permissions and approvals in Center.',
    ...t.verify.criteria.map(
      (c) => c.criterion + ' · ' + c.status + (details ? ' · ' + c.label : ''),
    ),
    ...(t.work.waiting.length ? ['Waiting on ' + t.work.waiting.join(', ')] : []),
    ...(details
      ? [
          t.spec.goal,
          ...t.spec.constraints,
          ...(t.spec.required_tests?.tests || []).map(testDescription),
          ...(plan?.steps.filter((s) => !s.done).map((s) => s.title) || []),
        ]
      : []),
  ].join('\n')
  return (
    <>
      <details className="guideSection">
        <summary>Prepare a context packet</summary>
        <p>Only the preview below is copied. Keep private task details on this device.</p>
        <label>
          <input
            type="checkbox"
            checked={details}
            onChange={(e) => {
              set(e.target.checked)
              note('')
            }}
          />{' '}
          Include goal, constraints, requirements, exact tests and open steps
        </label>
        <small>{new TextEncoder().encode(packet).length.toLocaleString()} bytes of context</small>
        <pre>{packet}</pre>
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(packet)
              note('Preview copied')
            } catch {
              note('Select and copy the preview manually.')
            }
          }}
        >
          Copy context
        </button>
        <small role="status">{message}</small>
      </details>
      <details className="guideSection">
        <summary>Compare routes and forecast cost</summary>
        <ProfilePanel task={t} />
      </details>
      <Critique t={t} />
    </>
  )
}
