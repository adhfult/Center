import { Replay } from './Insight'
import { Rows } from './WorkspaceTools'
import { actual, refundable, disputedExcess } from './core'
import { useState } from 'react'
import { Plus, ChevronRight, Search, ArrowRight } from 'lucide-react'
import {
  useCenter,
  Task,
  testDescription,
  Overlay,
  roles,
  roleNames,
  statusLabel,
  recordName,
  Mark,
  Status,
  catalog,
  money,
  isActive,
  latest,
  ago,
  date,
  status,
  kind,
  describe,
  Ready,
} from './core'
import { RowButton } from './overview'
import { PlanEditor, PlanBadge, plans, SavedViews } from './Planning'
import './tasks.css'

function Budget({ t }: { t: Task }) {
  const cap = BigInt(t.spec.budget_cents),
    spent = BigInt(actual(t)),
    held = BigInt(t.held)
  const width = (amount: bigint) => (cap ? Number((amount * 10000n) / cap) / 100 : 0) + '%'
  return (
    <span className="cardBudget">
      <span className="between">
        Budget <b>{money(cap)}</b>
      </span>
      <span className="costTrack" aria-hidden="true">
        <span style={{ width: width(spent) }} />
        <span style={{ width: width(held) }} />
      </span>
      <span className="between">
        <span className="costKey">Spent</span>
        {money(spent)}
      </span>
      <span className="between">
        <span className="costKey holdKey">Held</span>
        {money(held)}
      </span>
      <span className="between">
        Available <b>{money(t.available)}</b>
      </span>
      {BigInt(t.available) < cap - spent - held && (
        <small>Shared limit or cost review in effect</small>
      )}
    </span>
  )
}

export function Board() {
  const { data, open, taskName, skillName } = useCenter()
  const [filter, setFilter] = useState(''),
    [focus, setFocus] = useState(''),
    [q, query] = useState(''),
    [project, setProject] = useState('')
  const byId = plans(data)
  const projects = [
    ...new Set(
      Object.values(data.planning.plan)
        .map((p) => p.project)
        .filter(Boolean),
    ),
  ].sort()
  const overBudget = new Set(
    data.inbox.rows
      .filter((r) => r.need === 'approval' && BigInt(r.ceiling_cents) > BigInt(r.available_cents))
      .map((r) => r.task),
  )
  function matches(t: Task) {
    if (filter && !t.skills.some((p) => p.name === filter)) return false
    const { plan, waiting, incomplete, date } = byId(t.spec.id)
    if (project && plan?.project !== project) return false
    const fields = [
      t.spec.goal,
      t.spec.id,
      plan?.project,
      plan?.milestone,
      ...(plan?.steps.map((s) => s.title) || []),
    ]
    if (!fields.join(' ').toLowerCase().includes(q.trim().toLowerCase())) return false
    switch (focus) {
      case 'blocked':
        return isActive(t) && !t.work.ready
      case 'waiting':
        return isActive(t) && !!waiting.length
      case 'due':
        return isActive(t) && !!date
      case 'steps':
        return isActive(t) && !!incomplete
      case 'ready':
        return status(t) === 'Ready to close'
      case 'pressure':
        return (
          isActive(t) &&
          (overBudget.has(t.spec.id) ||
            (BigInt(t.spec.budget_cents) > 0n &&
              5n * BigInt(t.available) <= BigInt(t.spec.budget_cents)))
        )
      case 'holds':
        return BigInt(t.held) > 0n
      case 'open':
        return isActive(t)
      default:
        return true
    }
  }
  const tasks = data.tasks.filter(matches)
  const columns = ['Open', 'Awaiting approval', 'Ready to close', 'Closed']
  function lane(t: Task) {
    if (!isActive(t)) return 3
    if (status(t) === 'Awaiting approval') return 1
    return status(t) === 'Ready to close' ? 2 : 0
  }
  // The workspace already orders tasks by most recent activity.
  const lanes = columns.map((): Task[] => [])
  for (const t of tasks) lanes[lane(t)].push(t)
  return (
    <>
      <div className="toolbar boardFilters">
        <div className="searchfield">
          <Search />
          <input
            aria-label="Filter tasks"
            placeholder="Filter tasks…"
            value={q}
            onChange={(e) => query(e.target.value)}
          />
        </div>
        <select
          aria-label="Filter by skill"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="">All skills</option>
          {catalog(data).map((p) => (
            <option key={p.name} value={p.name}>
              {skillName(p.name)}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by progress"
          value={focus}
          onChange={(e) => setFocus(e.target.value)}
        >
          <option value="">All tasks</option>
          <option value="open">Active tasks</option>
          <option value="blocked">Blocked</option>
          <option value="ready">Ready to close</option>
          <option value="pressure">Budget pressure</option>
          <option value="holds">Money on hold</option>
          <option value="waiting">Waiting on another task</option>
          <option value="steps">Unfinished subtasks</option>
          <option value="due">Overdue or due this week</option>
        </select>
        {(projects.length > 0 || project) && (
          <select
            aria-label="Filter by project"
            value={project}
            onChange={(e) => setProject(e.target.value)}
          >
            <option value="">All projects</option>
            {project && !projects.includes(project) && (
              <option value={project}>{project} · unavailable</option>
            )}
            {projects.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        )}
        {!!(filter || focus || q || project) && (
          <button
            onClick={() => {
              setFilter('')
              setFocus('')
              query('')
              setProject('')
            }}
          >
            Clear filters
          </button>
        )}
      </div>
      <SavedViews
        current={{ filter, focus, q, project }}
        apply={(v) => {
          setFilter(v.filter)
          setFocus(v.focus)
          query(v.q)
          setProject(v.project)
        }}
      />
      {focus === 'pressure' && (
        <small>
          Active tasks with 20% or less of their budget available, or a request above the available
          amount.
        </small>
      )}
      {focus === 'blocked' && (
        <small>
          Active tasks with dependencies, missing or failed checks, pending approvals, held funds or
          unresolved costs.
        </small>
      )}
      <div className="board">
        {columns.map((name, i) => {
          const cards = lanes[i]
          return (
            <section key={name} className="lane">
              <h3>
                <i
                  style={{ background: 'var(--' + ['blue', 'orange', 'teal', 'subtle'][i] + ')' }}
                />
                {name}
                <span className="counter">{cards.length}</span>
                {!i && (
                  <button
                    className="icon"
                    aria-label="Add task"
                    onClick={() => open({ kind: 'create' })}
                  >
                    <Plus />
                  </button>
                )}
              </h3>
              <Rows items={cards} identity={JSON.stringify([filter, q, focus, project])}>
                {(t) => (
                  <button
                    className="panel kanban"
                    key={t.spec.id}
                    onClick={() => open({ kind: 'task', task: t })}
                  >
                    <span className="between">
                      <small>{t.history.length ? ago(latest(t)) : 'New task'}</small>
                      <ChevronRight size={14} />
                    </span>
                    <strong>{taskName(t)}</strong>
                    <span className="person">
                      <Mark name={t.skills[0].name} size={25} />
                      {t.skills.map((skill) => skillName(skill.name)).join(', ')}
                    </span>
                    <span className="between">
                      <Status value={status(t)} />
                      {t.verify.shipment === 'shipped' && !t.work.complete && (
                        <small>Review needed</small>
                      )}
                    </span>
                    <PlanBadge t={t} summary={byId(t.spec.id)} />
                    <Budget t={t} />
                  </button>
                )}
              </Rows>
              {!cards.length && (
                <div className="laneempty">
                  {q || filter || focus || project ? (
                    'No matching tasks'
                  ) : i === 0 ? (
                    <button className="plain" onClick={() => open({ kind: 'create' })}>
                      <Plus /> New task
                    </button>
                  ) : (
                    [
                      '',
                      'No requests awaiting approval',
                      'No tasks ready to close',
                      'Finished or paused tasks',
                    ][i]
                  )}
                </div>
              )}
            </section>
          )
        })}
      </div>
    </>
  )
}

export function TaskDetail({ t }: { t: Task }) {
  const { data, open, go, taskName, skillName } = useCenter()
  const rows = data.inbox.rows.filter(
    (r) => r.task === t.spec.id && ['approval', 'settlement', 'incident'].includes(r.need),
  )
  const active = isActive(t),
    legacy = t.version === 1
  const [all, show] = useState(false)
  const [search, find] = useState('')
  const [decisions, onlyDecisions] = useState(false)
  const actions = t.history
    .map((e, i) => ({ ...e, n: i + 1 }))
    .reverse()
    .filter((e) => {
      const a = e.action
      if (decisions && !e.verdict && !['approve', 'reject'].includes(a.op) && a.kind !== 'decision')
        return false
      const request =
        a.op === 'approve' || a.op === 'reject' ? t.history[a.id - 1].action : undefined
      return [
        recordName(kind(a)),
        describe(a),
        a.reason,
        request?.target,
        request?.tool,
        e.verdict,
        '#' + e.n,
      ]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase())
    })
  return (
    <Overlay name="Task details" wide>
      <div className="dialogbody">
        <div className="between">
          <code>{t.history.length ? 'Updated ' + ago(latest(t)) : 'New task'}</code>
          <Status value={status(t)} />
        </div>
        <h2>{taskName(t)}</h2>
        {t.verify.shipment === 'shipped' && !t.work.complete && (
          <p className="callout">
            Shipment recorded. Review the proof, financial records and plan before relying on this
            delivery.
          </p>
        )}
        <div className="person">
          <Mark name={t.skills[0].name} />
          {t.skills.map((p) => skillName(p.name)).join(', ')}
        </div>
        <div className="facts">
          {[
            ['Budget', t.spec.budget_cents],
            ['Spent', actual(t)],
            ['Held', t.held],
            ['Available', t.available],
          ].map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <b>{money(v)}</b>
            </div>
          ))}
        </div>
        {Number(t.verify.incidents) > 0 && (
          <p className="callout">
            Cost review open · {money(actual(t) + BigInt(t.held) + disputedExcess(t))} including
            reported charges and other holds.
          </p>
        )}
        {BigInt(t.loss) > 0n && (
          <p className="callout">
            {money(t.spent)} authorized · {money(t.loss)} confirmed excess included in spending.
          </p>
        )}
        {!legacy && refundable(t).length > 0 && (
          <button onClick={() => open({ kind: 'refund', task: t })}>Record a credit</button>
        )}
        {legacy ? (
          <p className="callout">
            This older task is read-only. Create an upgraded copy before adding changes.
          </p>
        ) : (
          <div className="actions">
            {active && (
              <button className="primary" onClick={() => open({ kind: 'request', task: t })}>
                <Plus /> Request action
              </button>
            )}
            {active && !t.history.length && (
              <button onClick={() => open({ kind: 'start', task: t })}>Start task</button>
            )}
            <button onClick={() => open({ kind: 'proof', task: t })}>Add evidence</button>
            {active || status(t) === 'Parked' || status(t) === 'Shipped' ? (
              <button
                disabled={!!rows.length}
                title={rows.length ? 'Resolve open requests and holds first' : ''}
                onClick={() => open({ kind: 'outcome', task: t })}
              >
                {active
                  ? 'Record outcome'
                  : status(t) === 'Parked'
                    ? 'Resume task'
                    : 'Update outcome'}
              </button>
            ) : null}
          </div>
        )}
        {rows.length > 0 && (
          <section className="panel mini">
            {rows.map((r) => (
              <RowButton row={r} key={r.event} />
            ))}
          </section>
        )}
        {!legacy && <PlanEditor t={t} key={t.spec.id} />}
        <details>
          <summary>Rules and permissions</summary>
          <small>Short name · {t.spec.id}</small>
          {t.spec.constraints.map((s, i) => (
            <p key={i}>{s}</p>
          ))}
          {Object.entries(t.spec.allowed_tools).map(([k, v]) => (
            <p key={k}>
              <b>{k}</b> · {v.join(', ')}
            </p>
          ))}
          <p>Additional approvals · {t.spec.approval_gates.join(', ') || 'None'}</p>
          {roles.map((r) => (
            <p key={r}>
              {roleNames[r]} · {t.spec.routes[r]}
            </p>
          ))}
        </details>
        <div className="between">
          <h3>Acceptance</h3>
          <Status
            value={
              t.verify.readiness === 'verified' ? 'Selected checks passed' : t.verify.readiness
            }
          />
        </div>
        {t.verify.criteria.map((c) => {
          const rule = t.spec.required_tests?.tests.find((r) => r.criterion === c.criterion)
          return (
            <div className="line" key={c.criterion}>
              <Ready checked={c.status === 'checked'} />
              <span>
                {c.label}
                {rule && <small className="taskTest">{testDescription(rule)}</small>}
              </span>
              <small>{statusLabel(c.status)}</small>
            </div>
          )
        })}
        <div className="actions">
          <button onClick={() => go('Evidence', t.spec.id)}>
            Explore evidence <ArrowRight />
          </button>
          <button onClick={() => go('Handoffs', t.spec.id)}>
            Preview handoff <ArrowRight />
          </button>
        </div>
        <div className="actions">
          <button className="link" onClick={() => go('Budgets', t.spec.id)}>
            Compare budgets
          </button>
          <button className="link" onClick={() => go('Simulation', t.spec.id)}>
            Simulate changes
          </button>
        </div>
        <Replay t={t} />
        <h3>Task history</h3>
        <div className="actions historySearch">
          <input
            aria-label="Search task history"
            placeholder="Find a decision or event…"
            value={search}
            onChange={(e) => find(e.target.value)}
          />
          <label>
            <input
              type="checkbox"
              checked={decisions}
              onChange={(e) => onlyDecisions(e.target.checked)}
            />{' '}
            Decisions only
          </label>
        </div>
        {!actions.length && (
          <small>
            {t.history.length
              ? 'No results. Try another term or clear the filter.'
              : 'Decisions and changes appear here when work starts.'}
          </small>
        )}
        {actions.slice(0, all ? undefined : 5).map((e) => (
          <div className="logitem" key={e.n}>
            <small>
              #{e.n} · {date(e.unix_seconds)} · {recordName(kind(e.action))}{' '}
              {e.verdict && ' · ' + statusLabel(e.verdict)}
            </small>
            <p>{describe(e.action)}</p>
            {e.action.op === 'outcome' && e.action.stars > 5 && (
              <small>Older rating of {e.action.stars} is outside the current 0–5 scale.</small>
            )}
            {['approve', 'reject'].includes(e.action.op) && (
              <button
                className="link"
                onClick={() => open({ kind: 'log', task: t, action: String(e.n) })}
              >
                View original request <ArrowRight />
              </button>
            )}
          </div>
        ))}
        {actions.length > 5 && (
          <button onClick={() => show(!all)}>
            {all ? 'Show recent' : 'All ' + actions.length + ' events'}
          </button>
        )}
      </div>
    </Overlay>
  )
}
