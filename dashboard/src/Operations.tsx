import { Briefing } from './Insight'
import { Rows, TodayLayout, CriticalPath, useWindow } from './WorkspaceTools'
import { actual } from './core'
import { useMemo, useState } from 'react'
import { ArrowRight, CalendarDays, GitBranch, ShieldCheck, Clock3 } from 'lucide-react'
import {
  countLabel,
  date,
  Field,
  isActive,
  latest,
  money,
  status,
  Status,
  sum,
  Task,
  useCenter,
  Workspace,
} from './core'
import { plans, lookup } from './Planning'
import { checkProblems, RowButton } from './overview'
import { signature } from './Intake'

function reasons(t: Task, summary: ReturnType<ReturnType<typeof plans>>) {
  const flags: string[] = []
  if (t.work.unavailable) flags.push('Workspace incomplete')
  if (t.work.waiting.length) flags.push('Waiting on ' + t.work.waiting.join(', '))
  if (t.work.incomplete) flags.push(countLabel(t.work.incomplete, 'open subtask'))
  if (t.verify.objections.some((o) => !o.resolution)) flags.push('Open dispute')
  if (t.verify.shipment === 'shipped' && t.verify.readiness !== 'verified')
    flags.push('Shipment needs proof review')
  if (Number(t.verify.incidents)) flags.push('Unresolved cost')
  if (summary.date && isActive(t)) flags.push(summary.date + ' · ' + summary.plan?.due)
  if (summary.plan?.estimate && BigInt(summary.plan.estimate) < BigInt(actual(t)) + BigInt(t.held))
    flags.push('Above estimate')
  if (
    BigInt(t.spec.budget_cents) > 0n &&
    isActive(t) &&
    BigInt(t.available) * 5n <= BigInt(t.spec.budget_cents)
  )
    flags.push('20% or less available')
  return flags
}
// Task summaries are immutable and replaced on any workspace change.
const derived = new WeakMap<Task, ReturnType<typeof calculateReturns>>()
function returns(t: Task) {
  const value = derived.get(t)
  if (value) return value
  const result = calculateReturns(t)
  derived.set(t, result)
  return result
}
function calculateReturns(t: Task) {
  const entry = isActive(t)
    ? undefined
    : t.history.findLast((e) => e.action.op === 'outcome' || e.action.kind === 'observe')
  const a = entry?.action
  const obs = a?.args
  const revenue = BigInt(obs?.[1] ?? a?.revenue_cents ?? 0)
  const cost = BigInt(actual(t)) + BigInt(obs?.[2] ?? 0)
  const duration = obs?.[3] ?? (a?.minutes ? String(a.minutes) : '?')
  return {
    time: entry?.unix_seconds || 0,
    revenue,
    cost,
    net: revenue - cost,
    minutes: duration === '?' ? null : BigInt(duration),
  }
}
function projectMap(data: Workspace) {
  const groups = new Map<string, Task[]>()
  for (const t of data.tasks) {
    const key = lookup(data.planning.plan, t.spec.id)?.project || ''
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(t)
  }
  return groups
}
function TaskLine({
  t,
  reason,
  evidence = false,
}: {
  t: Task
  reason: string
  evidence?: boolean
}) {
  const { open, taskName, go } = useCenter()
  return (
    <button
      className="workLink plain"
      onClick={() => (evidence ? go('Evidence', t.spec.id) : open({ kind: 'task', task: t }))}
    >
      <span>
        <strong>{taskName(t)}</strong>
        <small>{reason}</small>
      </span>
      <ArrowRight />
    </button>
  )
}
export function Today() {
  const { data, open, go } = useCenter()
  const find = plans(data)
  const priority = ['incident', 'approval', 'settlement']
  const queue = data.inbox.rows
    .filter((r) => priority.includes(r.need))
    .sort((a, b) => priority.indexOf(a.need) - priority.indexOf(b.need) || a.since - b.since)
  const active = data.tasks.filter(isActive)
  const due = active
    .filter((t) => find(t.spec.id).date)
    .sort((a, b) => find(a.spec.id).plan!.due.localeCompare(find(b.spec.id).plan!.due))
  const issues = new Set(checkProblems(data.tasks))
  const review = data.tasks.filter(
    (t) => issues.has(t) || (t.verify.shipment === 'shipped' && t.verify.readiness !== 'verified'),
  )
  const risk = [...projectMap(data)].filter(([, tasks]) =>
    tasks.some((t) => reasons(t, find(t.spec.id)).length || issues.has(t)),
  )
  const outcomes = data.tasks
    .filter((t) => !isActive(t))
    .sort((a, b) => returns(b).time - returns(a).time)
    .slice(0, 5)
  const planned = active.filter((t) => find(t.spec.id).plan?.estimate)
  const ready = active.filter((t) => t.work.ready)
  const next = queue[0]
  const focus = review[0] || due[0] || ready[0] || active[0]
  return (
    <>
      <div className="workLead panel">
        <div>
          <small>
            {new Date().toLocaleDateString(undefined, {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
            })}
          </small>
          <h2>
            {next
              ? next.need === 'incident'
                ? 'Resolve a cost overrun'
                : next.need === 'approval'
                  ? 'Review a request'
                  : 'Confirm the final cost'
              : focus
                ? review.length
                  ? 'Recheck the evidence'
                  : due.length
                    ? 'Review a deadline'
                    : ready.length
                      ? 'Record an outcome'
                      : 'Review active work'
                : 'Your queue is clear'}
          </h2>
          {next ? (
            <RowButton row={next} />
          ) : focus ? (
            <TaskLine
              t={focus}
              evidence={!!review.length}
              reason={
                review.length
                  ? 'The current evidence needs review'
                  : due.length
                    ? find(focus.spec.id).date
                    : ready.length
                      ? 'Checks passed and the plan is complete'
                      : 'Review the plan and next steps'
              }
            />
          ) : (
            <button onClick={() => open({ kind: 'create' })}>New task</button>
          )}
        </div>
        <div className="workTotals">
          {[
            [queue.length, queue.length === 1 ? 'Decision' : 'Decisions'],
            [review.length, review.length === 1 ? 'Proof review' : 'Proof reviews'],
            [due.length, 'Due soon or late'],
          ].map(([n, l]) => (
            <div key={l}>
              <b>{n}</b>
              <small>{l}</small>
            </div>
          ))}
        </div>
      </div>
      <Briefing />
      <TodayLayout>
        <section className="panel workStack">
          <h2>
            <ShieldCheck /> Decisions and costs
          </h2>
          {queue.length ? (
            <Rows items={queue}>
              {(r) => <RowButton key={r.task + r.need + r.event} row={r} />}
            </Rows>
          ) : (
            <p>No open requests, reservations or incidents.</p>
          )}
          <h3>
            Active tasks with estimates · {planned.length} of {active.length}
          </h3>
          <p>
            {money(sum(planned.map((t) => find(t.spec.id).plan!.estimate)))} planned ·{' '}
            {money(sum(planned.map((t) => actual(t))))} spent ·{' '}
            {money(sum(planned.map((t) => t.held)))} held
          </p>
          <button className="link" onClick={() => go('Budgets')}>
            Compare task budgets <ArrowRight />
          </button>
        </section>
        <section className="panel workStack">
          <h2>
            <CalendarDays /> Deadlines
          </h2>
          {due.length ? (
            <Rows items={due}>
              {(t) => (
                <TaskLine
                  key={t.spec.id}
                  t={t}
                  reason={find(t.spec.id).date + ' · ' + find(t.spec.id).plan!.due}
                />
              )}
            </Rows>
          ) : (
            <p>No deadlines in the next seven days or overdue.</p>
          )}
          <h3>Needs evidence review</h3>
          {review.length ? (
            <Rows items={review}>
              {(t) => (
                <TaskLine
                  key={t.spec.id}
                  t={t}
                  evidence
                  reason={
                    t.verify.observations.some((s) => s.endsWith(' review_support'))
                      ? 'Recheck supporting evidence'
                      : t.verify.observations.some((s) => s.endsWith(' critical_review'))
                        ? 'Required claim needs review'
                        : t.verify.objections.some((o) => !o.resolution)
                          ? 'Resolve an open dispute'
                          : t.verify.criteria
                              .filter((c) => c.status !== 'checked')
                              .map((c) => c.criterion + ' · ' + c.status.replaceAll('_', ' '))
                              .join(', ') || t.verify.readiness
                  }
                />
              )}
            </Rows>
          ) : (
            <p>No disputed, failed or outdated checks.</p>
          )}
        </section>
        <section className="panel workStack">
          <h2>
            <GitBranch /> Work at risk
          </h2>
          {!risk.length && <p>No project warnings.</p>}
          {
            <Rows items={risk}>
              {([p, tasks]) => (
                <div key={p}>
                  <h3>{p || 'No project assigned'}</h3>
                  {
                    <Rows
                      items={tasks.filter(
                        (t) => issues.has(t) || reasons(t, find(t.spec.id)).length,
                      )}
                    >
                      {(t) => {
                        const why = reasons(t, find(t.spec.id))
                        if (issues.has(t)) why.push('Evidence needs review')
                        return why.length ? (
                          <TaskLine key={t.spec.id} t={t} reason={why.join(' · ')} />
                        ) : null
                      }}
                    </Rows>
                  }
                </div>
              )}
            </Rows>
          }
          <button className="link" onClick={() => go('Projects')}>
            See all projects <ArrowRight />
          </button>
        </section>
        <section className="panel workStack">
          <h2>
            <Clock3 /> Recent outcomes
          </h2>
          {outcomes.length ? (
            outcomes.map((t) => (
              <TaskLine
                key={t.spec.id}
                t={t}
                reason={[status(t), date(returns(t).time), money(returns(t).net) + ' net'].join(
                  ' · ',
                )}
              />
            ))
          ) : (
            <p>Outcomes appear when work closes.</p>
          )}
        </section>
      </TodayLayout>
    </>
  )
}
function rate(ts: Task[]) {
  const inputs = ts.map(returns).filter((x) => x.minutes !== null)
  const mins = sum(inputs.map((x) => x.minutes!))
  const num = sum(inputs.map((x) => x.net)) * 60n
  return mins ? money((num + (num < 0n ? -1n : 1n) * (mins / 2n)) / mins) + '/hr' : 'Unknown rate'
}
export function Metrics({ tasks }: { tasks: Task[] }) {
  const verified = tasks.filter((t) => t.work.complete)
  const cost = sum(tasks.map((t) => returns(t).cost))
  const revenue = sum(tasks.map((t) => returns(t).revenue))
  const count = BigInt(verified.length)
  const corrections = tasks.reduce(
    (n, t) => n + t.verify.observations.filter((s) => s.endsWith(' corrected')).length,
    0,
  )
  const mins = sum(tasks.map((t) => returns(t).minutes ?? 0n))
  return (
    <div className="workStats">
      <strong>
        {money(revenue - cost)} net · {rate(tasks)}
      </strong>
      <small>
        {tasks.length} tasks · {verified.length} verified deliveries · {corrections} withdrawn
        checks
      </small>
      <small>
        {money(revenue)} revenue · {money(cost)} cost · {String(mins)} recorded min ·{' '}
        {count
          ? money((cost + count / 2n) / count) + ' per verified delivery'
          : 'No verified delivery yet'}
      </small>
    </div>
  )
}
export function Cohorts() {
  const { data, taskName, open, go } = useCenter()
  const [by, set] = useState('Project')
  const groups = new Map<string, { name: string; tasks: Task[] }>()
  function add(t: Task, key: string, name = key) {
    let pool = groups.get(key)
    if (!pool) {
      pool = { name, tasks: [] }
      groups.set(key, pool)
    }
    if (pool.tasks.at(-1) !== t) pool.tasks.push(t)
  }
  for (const t of data.tasks) {
    if (by === 'Project') add(t, lookup(data.planning.plan, t.spec.id)?.project || 'No project')
    else if (by === 'Skill version')
      for (const p of t.skills)
        add(t, signature(p), p.name + ' · ' + (p.metadata?.version || 'Unversioned'))
    else if (by === 'Model route') {
      const used = new Set(
        t.history.flatMap((e) => (e.action.op === 'request' ? [t.spec.routes[e.action.role]] : [])),
      )
      for (const name of used) add(t, name)
    } else {
      const time = returns(t).time
      if (time) add(t, new Date(time * 1000).toISOString().slice(0, 7))
    }
  }
  return (
    <section className="panel workStack">
      <div className="toolbar">
        <h2>Returns and reliability</h2>
        <Field name="Group results by">
          <select value={by} onChange={(e) => set(e.target.value)}>
            {['Project', 'Skill version', 'Model route', 'Outcome month'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </Field>
      </div>
      <small>
        Latest outcomes and current costs. Hourly rates include only tasks with measured time. Cost
        per verified delivery includes all group costs. Each task counts once per assigned skill
        version and requested model route. Groups overlap. Route labels don’t prove model use.
      </small>
      {!groups.size && <p>No records for this grouping.</p>}
      {[...groups.values()].map(({ name, tasks }, i) => (
        <details key={by + i} className="workGroup">
          <summary>
            {name} {by === 'Skill version' && ' · snapshot ' + (i + 1)} ·{' '}
            {money(sum(tasks.map((t) => returns(t).net)))} net
          </summary>
          <Metrics tasks={tasks} />
          {tasks.map((t) => (
            <button
              key={t.spec.id}
              className="workLink plain"
              onClick={() => open({ kind: 'task', task: t })}
            >
              {taskName(t)} · {money(returns(t).net)} net <ArrowRight />
            </button>
          ))}
        </details>
      ))}
      <button className="link" onClick={() => go('Experiments')}>
        Compare models on the same examples <ArrowRight />
      </button>
    </section>
  )
}
function ProjectDetails({ task: t }: { task: Task }) {
  const [expanded, set] = useState(false)
  return (
    <details onToggle={(e) => set(e.currentTarget.open)}>
      <summary>Routes, permissions and outcomes</summary>
      {expanded && (
        <>
          {Object.entries(t.spec.routes).map(([role, model]) => (
            <p key={role}>
              {role.replace('_', ' ')} → {model}
            </p>
          ))}
          {Object.entries(t.spec.allowed_tools).map(([tool, grants]) => (
            <p key={tool}>
              {tool} · {grants.join(', ')}
            </p>
          ))}
          <p>
            {money(returns(t).revenue)} revenue · {money(returns(t).net)} net · {rate([t])}
          </p>
        </>
      )}
    </details>
  )
}

export function Projects() {
  const { data, open, go, taskName } = useCenter()
  const [requested, set] = useState('')
  const [schedule, showSchedule] = useState(false)
  // Reuse the index on paging, selection and schedule changes. Keep date labels live.
  const { groups, tasks } = useMemo(() => {
    const groups = projectMap(data)
    const due = (t: Task) => lookup(data.planning.plan, t.spec.id)?.due || 'z'
    for (const rows of groups.values()) rows.sort((a, b) => due(a).localeCompare(due(b)))
    return { groups, tasks: new Map(data.tasks.map(t => [t.spec.id, t])) }
  }, [data])
  const filter = groups.has(requested) ? requested : ''
  if (requested !== filter) set(filter)
  const state = plans(data)
  const list = useMemo(
    () => filter ? (groups.get(filter) ?? []) : [...groups.values()].flat(),
    [groups, filter],
  )
  const view = useWindow(list.length, filter)
  const visible = new Map<string, Task[]>()
  for (const task of view.slice(list)) {
    const project = lookup(data.planning.plan, task.spec.id)?.project || ''
    if (!visible.has(project)) visible.set(project, [])
    visible.get(project)!.push(task)
  }
  return (
    <>
      <div className="toolbar">
        <Field name="Project timeline">
          <select value={filter} onChange={(e) => set(e.target.value)}>
            <option value="">All projects</option>
            {[...groups.keys()].filter(Boolean).map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </Field>
        <button aria-expanded={schedule} onClick={() => showSchedule(!schedule)}>
          Milestone schedule
        </button>
        <button onClick={() => go('Task board')}>Edit task plans</button>
      </div>
      {schedule && (
        <section className="panel workStack briefing">
          <h2>Milestone schedule</h2>
          <small>All matching tasks in deadline order. Open a task to edit its dependencies.</small>
          {list.length ? (
            <Rows
              identity={filter}
              items={[...list].sort((a, b) =>
                (state(a.spec.id).plan?.due || 'z').localeCompare(
                  state(b.spec.id).plan?.due || 'z',
                ),
              )}
            >
              {(t) => {
                const plan = state(t.spec.id).plan
                return (
                  <button
                    key={t.spec.id}
                    className="plain scheduleRow"
                    onClick={() => open({ kind: 'task', task: t })}
                  >
                    <strong>{plan?.due || 'Unscheduled'}</strong>
                    <span>
                      {plan?.milestone || 'No milestone'} · {taskName(t)}
                      <small>
                        {t.work.waiting.length
                          ? 'Waiting on ' + t.work.waiting.join(', ')
                          : status(t)}{' '}
                        · {t.work.incomplete} open steps
                      </small>
                    </span>
                  </button>
                )
              }}
            </Rows>
          ) : (
            <p>Assign a project and deadline in a task plan to start a schedule.</p>
          )}
        </section>
      )}
      {!groups.size && (
        <section className="panel workStack">
          <h2>Organize a project</h2>
          <p>Add a task, then give it a project and milestone in its plan.</p>
        </section>
      )}
      {view.controls}
      {[...visible].map(([p, rows]) => {
        const group = groups.get(p)!
        const milestones = new Map<string, Task[]>()
        for (const t of rows) {
          const key = state(t.spec.id).plan?.milestone || 'No milestone'
          if (!milestones.has(key)) milestones.set(key, [])
          milestones.get(key)!.push(t)
        }
        return (
          <section className="panel workStack projectGroup" key={p}>
            <div className="toolbar">
              <h2>{p || 'No project assigned'}</h2>
              <span className="tag">
                {group.filter((t) => t.work.complete).length} of {group.length} delivered and
                verified
              </span>
            </div>
            <Metrics tasks={group} />
            <CriticalPath group={group} all={tasks} />
            {[...milestones].map(([name, rows]) => (
              <div key={name} className="milestone">
                <h3>{name}</h3>
                {rows.map((t) => {
                  const key = t.spec.id
                  const { plan } = state(key)
                  const flags = reasons(t, state(key))
                  const decisions = t.history.filter((e) => e.action.op === 'request')
                  return (
                    <article key={key} className="workNode">
                      <div className="toolbar">
                        <small>
                          {plan?.due
                            ? 'Due ' + plan.due
                            : latest(t)
                              ? 'Last activity ' + date(latest(t))
                              : 'No due date'}
                        </small>
                        <Status value={status(t)} />
                      </div>
                      <button className="plain" onClick={() => open({ kind: 'task', task: t })}>
                        <strong>{taskName(t)}</strong>
                      </button>
                      {flags.length > 0 && <p className="riskText">{flags.join(' · ')}</p>}
                      {!!plan?.depends.length && (
                        <div className="choices">
                          {plan.depends.map((id) => (
                            <button
                              key={id}
                              className="dependency"
                              disabled={!tasks.has(id)}
                              onClick={() => open({ kind: 'task', task: tasks.get(id) })}
                            >
                              <GitBranch />
                              {tasks.get(id)?.work.complete ? 'Verified' : 'Waiting on'} · {id}
                            </button>
                          ))}
                        </div>
                      )}
                      <small>
                        {t.skills
                          .map((s) => s.name + ' ' + (s.metadata?.version || ''))
                          .join(' · ')}{' '}
                        · {decisions.length} requests · {money(actual(t))} spent of{' '}
                        {money(t.spec.budget_cents)} · {money(t.held)} held
                      </small>
                      <ProjectDetails task={t} />
                      <div className="actions">
                        <button className="link" onClick={() => go('Evidence', key)}>
                          Evidence ·{' '}
                          {t.verify.criteria.filter((c) => c.status === 'checked').length}/
                          {t.verify.criteria.length} checks
                        </button>
                        <button className="link" onClick={() => go('Handoffs', key)}>
                          Handoff
                        </button>
                        <button className="link" onClick={() => go('Simulation', key)}>
                          Simulate
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>
            ))}
          </section>
        )
      })}
    </>
  )
}
