import { useState, useEffect } from 'react'
import { Plus, ChevronRight, Search, ArrowRight, ShieldCheck } from 'lucide-react'
import {
  useCenter,
  Task,
  Pack,
  Routes,
  Modal,
  Decision,
  Overlay,
  Form,
  Field,
  lines,
  value,
  perms,
  roles,
  title,
  label,
  Mark,
  Status,
  api,
  catalog,
  money,
  cents,
  dollars,
  isActive,
  latest,
  ago,
  date,
  status,
  kind,
  describe,
  Ready,
  ActionMark,
  eventBody,
  receipts,
  Empty,
  ErrorBox,
} from './core'
import { RowButton } from './overview'

const fallback: Pack = {
  name: 'local-review',
  purpose: 'Review supplied notes locally.',
  inputs: ['Notes'],
  outputs: ['Findings'],
  tools: ['notes'],
  permissions: ['read'],
  cost_estimate_cents: '0',
  tests: ['Confirm every finding has a source'],
}
export function RoutesFields({ routes }: { routes: Routes }) {
  return (
    <div className="two">
      {roles.map((r) => (
        <Field name={title(r) + ' model'} key={r}>
          <input name={r} defaultValue={routes[r]} required />
        </Field>
      ))}
    </div>
  )
}
export const readRoutes = (d: FormData) =>
  Object.fromEntries(roles.map((r) => [r, value(d, r)])) as Routes
export function Create({ pack }: { pack?: Pack }) {
  const { data, commit } = useCenter()
  const packs = catalog(data)
  if (!packs.length) packs.push(fallback)
  const [selected, select] = useState(pack?.name || packs[0].name)
  const p = packs.find((p) => p.name === selected)!
  const [goal, setGoal] = useState(''),
    [id, setId] = useState<string | null>(null)
  return (
    <Overlay name="New task" wide>
      <Form
        button="Create task"
        submit={async (d) => {
          const allowed = Object.fromEntries(
            p.tools.map((tool, i) => [tool, d.getAll('tool' + i)]).filter(([, g]) => g.length),
          )
          const spec = {
            id: value(d, 'id'),
            goal: goal.trim(),
            constraints: lines(value(d, 'constraints')),
            allowed_tools: allowed,
            approval_gates: d.getAll('gate'),
            acceptance: lines(value(d, 'acceptance')),
            routes: readRoutes(d),
            budget_cents: cents(value(d, 'budget')),
          }
          await commit({ op: 'new', spec, skills: [p] }, 'Task created')
        }}
      >
        <Field name="Task goal">
          <input
            required
            autoFocus
            placeholder="What should this agent accomplish?"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
          />
        </Field>
        <div className="two">
          <Field name="Task ID">
            <input
              required
              name="id"
              maxLength={64}
              pattern="([A-Za-z0-9_]|-)+"
              value={
                id ??
                goal
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')
                  .replace(/^-|-$/g, '')
                  .slice(0, 64)
              }
              onChange={(e) => setId(e.target.value)}
            />
          </Field>
          <Field name="Budget ($)">
            <input name="budget" defaultValue="0.00" inputMode="decimal" required />
          </Field>
        </div>
        <Field name="Agent skill">
          <select value={selected} onChange={(e) => select(e.target.value)}>
            {packs.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name} · {p.metadata ? 'v' + p.metadata.version : 'Original'} ·{' '}
                {money(p.cost_estimate_cents)} minimum
              </option>
            ))}
          </select>
        </Field>
        <Field name="Constraints">
          <textarea name="constraints" placeholder="One per line" rows={2} />
        </Field>
        <Field name="Acceptance criteria">
          <textarea required name="acceptance" placeholder="One required check per line" rows={2} />
        </Field>
        <fieldset key={p.name}>
          <legend>Allowed tools and permissions</legend>
          <small>Grant only what this task needs. Unchecked actions stay forbidden.</small>
          {p.tools.map((tool, i) => (
            <div key={i} className="grant">
              <strong>{tool}</strong>
              <div className="choices">
                {p.permissions.map((perm, j) => (
                  <label key={j}>
                    <input type="checkbox" name={'tool' + i} value={perm} />
                    {label(perm)}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </fieldset>
        <fieldset>
          <legend>Require manual review</legend>
          <div className="choices">
            {['read', 'write'].map((perm) => (
              <label key={perm}>
                <input defaultChecked type="checkbox" name="gate" value={perm} />
                {label(perm)}
              </label>
            ))}
          </div>
          <small>Delete, spend, send, publish and every paid request always require approval.</small>
        </fieldset>
        <details>
          <summary>Model routing</summary>
          <RoutesFields routes={data.routes} />
        </details>
      </Form>
    </Overlay>
  )
}

export function Board() {
  const { data, open } = useCenter()
  const [filter, setFilter] = useState(''),
    [q, query] = useState('')
  const tasks = data.tasks.filter(
    (t) =>
      (!filter || t.skills.some((p) => p.name === filter)) &&
      (t.spec.goal + ' ' + t.spec.id).toLowerCase().includes(q.toLowerCase()),
  )
  const columns = ['Queued', 'In progress', 'Review', 'Closed']
  function lane(t: Task) {
    return !isActive(t) ? 3 : !t.history.length ? 0 : status(t) === 'In progress' ? 1 : 2
  }
  return (
    <>
      <div className="toolbar">
        <div className="searchfield">
          <Search />
          <input
            aria-label="Filter tasks"
            placeholder="Filter tasks…"
            value={q}
            onChange={(e) => query(e.target.value)}
          />
        </div>
        <select aria-label="Filter by agent" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">All agents</option>
          {catalog(data).map((p) => (
            <option key={p.name} value={p.name}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div className="board">
        {columns.map((name, i) => {
          const cards = tasks.filter((t) => lane(t) === i).sort((a, b) => latest(b) - latest(a))
          return (
            <section key={name} className="lane">
              <h3>
                <i style={{ background: 'var(--' + ['subtle', 'blue', 'orange', 'teal'][i] + ')' }} />
                {name}
                <span className="counter">{cards.length}</span>
                {!i && (
                  <button
                    className="icon"
                    aria-label="Add queued task"
                    onClick={() => open({ kind: 'create' })}
                  >
                    <Plus />
                  </button>
                )}
              </h3>
              {cards.map((t) => (
                <button
                  className="panel kanban"
                  key={t.spec.id}
                  onClick={() => open({ kind: 'task', task: t })}
                >
                  <span className="between">
                    <code>{t.spec.id}</code>
                    <ChevronRight size={14} />
                  </span>
                  <strong>{t.spec.goal}</strong>
                  <span className="person">
                    <Mark name={t.skills[0].name} size={25} />
                    {title(t.skills[0].name)}
                  </span>
                  <div className="between">
                    <Status value={status(t)} />
                    <small>{money(t.spent)}</small>
                  </div>
                  <progress
                    aria-label="Budget used"
                    value={Number(t.spent) + Number(t.held)}
                    max={Number(t.spec.budget_cents) || 1}
                  />
                </button>
              ))}
              {!cards.length && (
                <div className="laneempty">
                  {q || filter ? (
                    'No matching tasks'
                  ) : i === 0 ? (
                    <button className="plain" onClick={() => open({ kind: 'create' })}>
                      <Plus /> New task
                    </button>
                  ) : (
                    [
                      '',
                      'Tasks with recorded activity',
                      'Requests and verified work',
                      'Shipped, parked or killed tasks',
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
  const { data, open, go } = useCenter()
  const rows = data.inbox.rows.filter(
    (r) => r.task === t.spec.id && ['approval', 'settlement', 'incident'].includes(r.need),
  )
  const active = isActive(t),
    legacy = t.version === 1
  const [all, show] = useState(false)
  const actions = t.history.map((e, i) => ({ ...e, n: i + 1 })).reverse()
  return (
    <Overlay name="Task details" wide>
      <div className="dialogbody">
        <div className="between">
          <code>
            {t.spec.id} · revision {t.history.length}
          </code>
          <Status value={status(t)} />
        </div>
        <h2>{t.spec.goal}</h2>
        <div className="person">
          <Mark name={t.skills[0].name} />
          {t.skills.map((p) => title(p.name)).join(', ')}
        </div>
        <div className="facts">
          {[
            ['Cap', t.spec.budget_cents],
            ['Spent', t.spent],
            ['Reserved', t.held],
            ['Available', t.available],
          ].map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <b>{money(v)}</b>
            </div>
          ))}
        </div>
        {legacy ? (
          <p className="callout">
            Version 1 is read-only here. Migrate a copy with the CLI to edit this task.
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
                {active ? 'Record outcome' : status(t) === 'Parked' ? 'Resume task' : 'Update outcome'}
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
        <details>
          <summary>Scope and permissions</summary>
          {t.spec.constraints.map((s, i) => (
            <p key={i}>{s}</p>
          ))}
          {Object.entries(t.spec.allowed_tools).map(([k, v]) => (
            <p key={k}>
              <b>{k}</b> · {v.join(', ')}
            </p>
          ))}
          <p>Extra gates · {t.spec.approval_gates.join(', ') || 'None'}</p>
          {roles.map((r) => (
            <p key={r}>
              {title(r)} · {t.spec.routes[r]}
            </p>
          ))}
        </details>
        <div className="between">
          <h3>Acceptance</h3>
          <Status value={t.verify.readiness} />
        </div>
        {t.verify.criteria.map((c) => (
          <div className="line" key={c.criterion}>
            <Ready checked={c.status === 'checked'} />
            <span>{c.label}</span>
            <small>{label(c.status)}</small>
          </div>
        ))}
        <div className="actions">
          <button onClick={() => go('Evidence', t.spec.id)}>
            Explore evidence <ArrowRight />
          </button>
          <button onClick={() => go('Handoffs', t.spec.id)}>
            Preview handoff <ArrowRight />
          </button>
        </div>
        <h3>Event history</h3>
        {actions.slice(0, all ? undefined : 5).map((e) => (
          <div className="logitem" key={e.n}>
            <small>
              #{e.n} · {date(e.unix_seconds)} · {label(kind(e.action))}{' '}
              {e.verdict && ' · ' + label(e.verdict)}
            </small>
            <p>{describe(e.action)}</p>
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
function historyReplace(tab: string) {
  window.history.replaceState(null, '', tab === 'Reserved' ? '#approvals/reserved' : '#approvals')
}
export function Approvals() {
  const { data, open } = useCenter()
  const [tab, set] = useState(location.hash === '#approvals/reserved' ? 'Reserved' : 'Review')
  useEffect(() => {
    const sync = () => set(location.hash === '#approvals/reserved' ? 'Reserved' : 'Review')
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  const pending = data.inbox.rows.filter((r) => r.need === 'approval'),
    holds = data.inbox.rows.filter((r) => ['settlement', 'incident'].includes(r.need))
  const rows = tab === 'Review' ? pending : holds
  const history = data.tasks
    .flatMap((t) =>
      t.history
        .map((e, n) => ({ t, e, n }))
        .filter(
          ({ e }) =>
            ['approve', 'reject'].includes(e.action.op) ||
            ['over_budget', 'forbidden'].includes(e.verdict || ''),
        ),
    )
    .sort((a, b) => b.e.unix_seconds - a.e.unix_seconds)
  return (
    <>
      <div className="tabs">
        {['Review', 'Reserved', 'History'].map((v, i) => (
          <button
            key={v}
            aria-pressed={tab === v}
            className={tab === v ? 'active' : ''}
            onClick={() => {
              set(v)
              historyReplace(v)
            }}
          >
            {v} <span>{[pending, holds, history][i].length}</span>
          </button>
        ))}
      </div>
      {tab === 'History' ? (
        <section className="panel">
          {history.map(({ e, t, n }) => (
            <button
              className="plain reviewlist"
              key={t.spec.id + ':' + n}
              onClick={() => open({ kind: 'task', task: t })}
            >
              <Mark name={t.skills[0].name} />
              <span className="truncate">
                <strong>
                  {t.spec.goal} · #{n + 1}
                </strong>
                <small>{describe(e.action)}</small>
              </span>
              <Status
                value={
                  e.action.op === 'reject'
                    ? 'Rejected'
                    : e.verdict === 'allowed'
                      ? 'Approved'
                      : e.verdict || 'Denied'
                }
              />
              <small>{date(e.unix_seconds)}</small>
            </button>
          ))}
          {!history.length && !data.inbox.incomplete && (
            <Empty
              heading="No decisions yet"
              detail="Approval decisions and policy denials will appear here."
            />
          )}
        </section>
      ) : (
        <section className="panel">
          {rows
            .sort((a, b) => b.since - a.since)
            .map((r) => {
              const t = data.tasks.find((t) => t.spec.id === r.task)!,
                a = t.history[r.event - 1].action
              return (
                <button
                  key={t.spec.id + ':' + r.event}
                  className="plain reviewlist"
                  onClick={() => open({ kind: tab === 'Review' ? 'review' : 'money', row: r, task: t })}
                >
                  <ActionMark permission={a.permission} />
                  <span className="truncate">
                    <strong>{t.spec.goal}</strong>
                    <small>
                      #{r.event} · {label(a.permission)} · {a.tool} / {a.target}
                    </small>
                  </span>
                  <span className="end">
                    <b>{money(r.ceiling_cents)}</b>
                    <small>{r.need === 'approval' ? 'Maximum' : label(r.need)}</small>
                  </span>
                  <small>{ago(r.since)}</small>
                  <span className="pillbtn">
                    {tab === 'Review' ? 'Review' : 'Reconcile'}
                    <ChevronRight size={16} />
                  </span>
                </button>
              )
            })}
          {!rows.length &&
            (data.inbox.incomplete ? (
              <Empty
                heading="Incomplete queue"
                detail="Check the invalid records before relying on the queue."
              />
            ) : (
              <Empty
                heading={tab === 'Review' ? 'No pending approvals' : 'No open reservations'}
                detail={
                  tab === 'Review'
                    ? 'Gated requests appear here before they can be approved.'
                    : 'Paid approvals stay here until costs are settled.'
                }
              />
            ))}
        </section>
      )}
    </>
  )
}

function DecisionBox({ d }: { d: Decision }) {
  return (
    <div className="panel decision">
      <div className="between">
        <Status value={d.verdict} />
        <b>{label(d.rule)}</b>
      </div>
      <p>{d.next_step}</p>
      <div className="facts">
        {[
          ['Available', d.available_cents],
          ['Maximum', d.requested_cents],
          ['After', d.after_cents],
          ['Shortfall', d.shortfall_cents],
        ].map(([name, v]) => (
          <div key={name}>
            <small>{name}</small>
            <b>{money(v)}</b>
          </div>
        ))}
      </div>
      <small>
        Task grant {d.task_grant ? 'yes' : 'no'} · Skill grant {d.skill_grant ? 'yes' : 'no'} · Spend
        grant {d.spend_grant ? 'yes' : 'no'}
      </small>
    </div>
  )
}

export function TaskAction({ m }: { m: Modal }) {
  const { commit, data } = useCenter()
  const t = m.task!,
    r = m.row,
    req = r ? t.history[r.event - 1].action : null
  const [key] = useState(receipts)
  const [choice, choose] = useState('')
  const [preview, setPreview] = useState<{ args: string[]; current: Decision } | null>(null)
  const [reason, setReason] = useState(''),
    [failure, fail] = useState('')
  const [skill, setSkill] = useState(t.skills[0].name)
  const p = t.skills.find((p) => p.name === skill)!
  const send = (verb: string, args: string[], message = 'Event recorded') =>
    commit(eventBody(t, verb, args, key), message)
  const stale = data.tasks.find((x) => x.spec.id === t.spec.id)
  const changed = !stale || stale.history.length !== t.history.length || stale.available !== t.available
  useEffect(() => {
    if (m.kind !== 'review') return
    api<{ current: Decision; pending: boolean; revision: number }>({
      op: 'explain',
      id: t.spec.id,
      event: r!.event,
    })
      .then((v) => {
        if (!v.pending || v.revision !== t.history.length || v.current.available_cents !== t.available)
          fail('The request changed. Close this review and refresh.')
        else setPreview({ args: [], current: v.current })
      })
      .catch((e) => fail(e.message))
  }, [])
  if (m.kind === 'start')
    return (
      <Overlay name="Start task">
        <Form
          button="Record start"
          submit={(d) => send('evidence', ['decision', 'Start', value(d, 'reason')], 'Task started')}
        >
          <strong>{t.spec.goal}</strong>
          <Field name="First step">
            <input required name="reason" placeholder="Describe your first step" />
          </Field>
        </Form>
      </Overlay>
    )
  if (m.kind === 'request')
    return (
      <Overlay name="Request action">
        <Form
          button={preview ? 'Record request' : 'Preview decision'}
          disabled={changed}
          submit={async (d) => {
            if (preview) return send('request', preview.args, 'Request recorded')
            const args = ['skill', 'role', 'tool', 'permission', 'target']
              .map((k) => value(d, k))
              .concat(cents(value(d, 'amount')))
            const v = await api<{ current: Decision; revision: number }>({
              op: 'preview',
              id: t.spec.id,
              args,
            })
            if (v.revision !== t.history.length || v.current.available_cents !== t.available)
              throw Error('Balance or revision changed. Refresh the task.')
            setPreview({ args, current: v.current })
          }}
        >
          <strong>{t.spec.goal}</strong>
          <fieldset className="formfields" disabled={!!preview}>
            <div className="two">
              <Field name="Skill pack">
                <select name="skill" value={skill} onChange={(e) => setSkill(e.target.value)}>
                  {t.skills.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field name="Model route">
                <select name="role">
                  {roles.map((r) => (
                    <option value={r} key={r}>
                      {title(r)} · {t.spec.routes[r]}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="two">
              <Field name="Tool">
                <select name="tool">
                  {p.tools.map((tool) => (
                    <option key={tool}>{tool}</option>
                  ))}
                </select>
              </Field>
              <Field name="Permission">
                <select name="permission">
                  {perms.map((v) => (
                    <option key={v} value={v}>
                      {label(v)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field name="Exact target">
              <input name="target" required placeholder="e.g. notes/brief.md" />
            </Field>
            <Field
              name="Maximum cost ($)"
              hint={
                'Skill estimate ' + money(p.cost_estimate_cents) + ' · Available ' + money(t.available)
              }
            >
              <input
                key={p.name}
                name="amount"
                defaultValue={dollars(p.cost_estimate_cents)}
                required
                inputMode="decimal"
              />
            </Field>
          </fieldset>
          {preview && (
            <>
              <DecisionBox d={preview.current} />
              <button type="button" onClick={() => setPreview(null)}>
                Edit request
              </button>
            </>
          )}
          <small>Records a proposal only. No tool runs or payments are made.</small>
          {changed && <ErrorBox error="Task changed. Reopen it to review the current version." />}
        </Form>
      </Overlay>
    )
  if (r && req) {
    const review = m.kind === 'review',
      incident = r.need === 'incident'
    const canApprove = preview?.current.verdict === 'pending'
    return (
      <Overlay
        name={review ? 'Review request' : incident ? 'Resolve incident' : 'Reconcile reservation'}
      >
        <Form
          button={
            review
              ? choice === 'reject'
                ? 'Confirm rejection'
                : 'Confirm approval'
              : incident
                ? 'Resolve incident'
                : choice === 'incident'
                  ? 'Report overrun'
                  : 'Settle reservation'
          }
          danger={choice === 'reject'}
          disabled={
            changed ||
            t.version === 1 ||
            (review &&
              (!choice ||
                !reason.trim() ||
                !preview ||
                !!failure ||
                (choice === 'approve' && !canApprove)))
          }
          submit={(d) =>
            review
              ? send(
                  choice,
                  [String(r.event), reason.trim()],
                  choice === 'approve' ? 'Request approved' : 'Request rejected',
                )
              : send(
                  incident ? 'resolve' : choice || 'settle',
                  [
                    String(r.event),
                    cents(value(d, 'amount')),
                    ...(incident || choice === 'incident' ? [value(d, 'reason')] : []),
                  ],
                  'Reservation updated',
                )
          }
        >
          <div className="between">
            <code>
              {t.spec.id} · #{r.event}
            </code>
            <Status value={r.need} />
          </div>
          <h3>{t.spec.goal}</h3>
          <div className="requestSummary">
            <ActionMark permission={req.permission} />
            <div>
              <strong>
                {label(req.permission)} via {req.tool} · {money(req.ceiling_cents)} max
              </strong>
              <code>{req.target}</code>
            </div>
          </div>
          <small>
            {req.skill} · {title(req.role)} · {t.spec.routes[req.role]}
          </small>
          {t.spec.constraints.map((s, i) => (
            <div className="line" key={i}>
              <ShieldCheck size={16} />
              {s}
            </div>
          ))}
          {review ? (
            <>
              {preview && <DecisionBox d={preview.current} />}
              <div className="choices">
                <label>
                  <input
                    name="decision"
                    type="radio"
                    disabled={!canApprove}
                    checked={choice === 'approve'}
                    onChange={() => choose('approve')}
                  />
                  Approve once
                </label>
                <label>
                  <input
                    name="decision"
                    type="radio"
                    checked={choice === 'reject'}
                    onChange={() => choose('reject')}
                  />
                  Reject
                </label>
              </div>
              <Field name="Reason for decision">
                <textarea required value={reason} rows={2} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <small>This records a decision only. No external action will run.</small>
            </>
          ) : (
            <>
              {!incident && (
                <Field name="Action">
                  <select onChange={(e) => choose(e.target.value)}>
                    <option value="settle">Settle actual cost</option>
                    <option value="incident">Report an overrun</option>
                  </select>
                </Field>
              )}
              <Field
                name="Actual cost ($)"
                hint={
                  incident
                    ? 'Corrected amount must fit the original ceiling.'
                    : 'Enter zero only after cancellation is confirmed.'
                }
              >
                <input name="amount" inputMode="decimal" required />
              </Field>
              {(incident || choice === 'incident') && (
                <Field name="Reason">
                  <input name="reason" required />
                </Field>
              )}
            </>
          )}
          <ErrorBox
            error={
              t.version === 1
                ? 'Migrate this v1 task in the CLI to record events.'
                : changed
                  ? 'Task changed. Close and review again.'
                  : failure
            }
          />
        </Form>
      </Overlay>
    )
  }
  const parked = status(t) === 'Parked',
    shipped = status(t) === 'Shipped',
    finish = choice || 'shipped'
  return (
    <Overlay name={parked ? 'Resume task' : shipped ? 'Update outcome' : 'Record outcome'}>
      <Form
        button={parked ? 'Resume task' : 'Save outcome'}
        submit={async (d) => {
          if (parked) return send('resume', [], 'Task resumed')
          if (finish !== 'shipped')
            return send('stop', [finish, value(d, 'feedback'), value(d, 'revisit')], 'Task ' + finish)
          const metrics = [value(d, 'minutes'), value(d, 'stars'), value(d, 'feedback')]
          if (shipped)
            return send(
              'observe',
              [
                value(d, 'point'),
                cents(value(d, 'revenue')),
                cents(value(d, 'direct')),
                metrics[0],
                value(d, 'days'),
                ...metrics.slice(1),
              ],
              'Outcome updated',
            )
          return send('outcome', [finish, cents(value(d, 'revenue')), ...metrics], 'Shipment recorded')
        }}
      >
        <strong>{t.spec.goal}</strong>
        {parked ? (
          <p>This reopens the task and keeps its history.</p>
        ) : (
          <>
            {!shipped && (
              <Field name="Outcome">
                <select
                  name="outcome"
                  aria-label="Outcome"
                  value={finish}
                  onChange={(e) => choose(e.target.value)}
                >
                  {['shipped', 'parked', 'killed'].map((v) => (
                    <option value={v} key={v}>
                      {label(v)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {shipped && (
              <div className="two">
                <Field name="Checkpoint">
                  <select name="point">
                    <option value="ship">Shipment</option>
                    <option value="7d">7 days</option>
                    <option value="30d">30 days</option>
                  </select>
                </Field>
                <Field name="Elapsed days">
                  <input name="days" required type="number" min="0" />
                </Field>
                <Field name="Extra direct costs ($)">
                  <input name="direct" required defaultValue="0.00" />
                </Field>
              </div>
            )}
            {finish === 'shipped' ? (
              <div className="two">
                {['Revenue ($)', 'Active minutes', 'Stars (0–5)'].map((v, i) => (
                  <Field name={v} key={v}>
                    <input
                      name={['revenue', 'minutes', 'stars'][i]}
                      required
                      type="number"
                      step={i ? 1 : 0.01}
                      min="0"
                      max={i === 2 ? 5 : undefined}
                    />
                  </Field>
                ))}
              </div>
            ) : (
              <Field name="When to revisit">
                <input required name="revisit" />
              </Field>
            )}
            <Field name={finish === 'shipped' ? 'Feedback' : 'Reason'}>
              <input required name="feedback" />
            </Field>
            <p className="callout">
              Readiness · {label(t.verify.readiness)}. Recording an outcome does not publish work or
              override checks.
            </p>
          </>
        )}
      </Form>
    </Overlay>
  )
}
