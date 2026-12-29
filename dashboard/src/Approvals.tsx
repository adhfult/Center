import { useState, useEffect } from 'react'
import { ChevronRight, ArrowRight, ShieldCheck } from 'lucide-react'
import {
  useCenter,
  actual,
  pool,
  refundable,
  Task,
  Modal,
  Decision,
  Overlay,
  Form,
  Field,
  value,
  perms,
  roles,
  roleNames,
  statusLabel,
  recordName,
  label,
  Mark,
  Status,
  api,
  money,
  cents,
  dollars,
  ago,
  date,
  status,
  kind,
  describe,
  ActionMark,
  eventBody,
  receipts,
  Empty,
  ErrorBox,
} from './core'
import { useWindow } from './WorkspaceTools'
import { plans } from './Planning'

function approvalTab() {
  return location.hash === '#approvals/reserved'
    ? 'Reserved'
    : location.hash === '#approvals/history'
      ? 'History'
      : 'Review'
}
function requestNumber(t: Task, event: number) {
  const a = t.history[event - 1]?.action
  return a?.op === 'approve' || a?.op === 'reject' ? a.id : event
}

export function Approvals() {
  const { data, open, taskName } = useCenter()
  const [tab, set] = useState<string>(approvalTab)
  const [permission, filterPermission] = useState('')
  const [age, filterAge] = useState('')
  const [cost, filterCost] = useState('')
  useEffect(() => {
    const sync = () => set(approvalTab())
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  const pending = data.inbox.rows.filter((r) => r.need === 'approval'),
    holds = data.inbox.rows.filter((r) => ['settlement', 'incident'].includes(r.need))
  const tasks = new Map(data.tasks.map((t) => [t.spec.id, t]))
  const now = Date.now() / 1000
  function matches(t: Task, event: number, since: number) {
    const a = t.history[requestNumber(t, event) - 1]?.action
    if (a?.op !== 'request' || (permission && a.permission !== permission)) return false
    if (age === 'today' && now - since >= 86400) return false
    if (age === 'older' && now - since < 86400) return false
    const max = BigInt(a.ceiling_cents)
    return (
      !cost ||
      (cost === 'free' ? max === 0n : cost === 'small' ? max > 0n && max <= 500n : max > 500n)
    )
  }
  const rows = (tab === 'Review' ? pending : holds).filter((r) => {
    const t = tasks.get(r.task)
    return t && matches(t, r.event, r.since)
  })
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
  const decisions = history.filter(({ e, t, n }) => matches(t, n + 1, e.unix_seconds))
  const view = useWindow(
    tab === 'History' ? decisions.length : rows.length,
    JSON.stringify([tab, age, cost, permission]),
  )
  const filtered = permission || cost || age
  function reset() {
    filterAge('')
    filterCost('')
    filterPermission('')
  }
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
              window.history.replaceState(null, '', '#approvals' + (i ? '/' + v.toLowerCase() : ''))
            }}
          >
            {v} <span>{[pending, holds, history][i].length}</span>
          </button>
        ))}
      </div>
      <div className="toolbar approvalFilters">
        <select
          aria-label="Filter by permission"
          value={permission}
          onChange={(e) => filterPermission(e.target.value)}
        >
          <option value="">All permissions</option>
          {perms.map((p) => (
            <option key={p} value={p}>
              {label(p)}
            </option>
          ))}
        </select>
        <select aria-label="Filter by age" value={age} onChange={(e) => filterAge(e.target.value)}>
          <option value="">Any age</option>
          <option value="today">Last 24 hours</option>
          <option value="older">24 hours or more</option>
        </select>
        <select
          aria-label="Filter by maximum cost"
          value={cost}
          onChange={(e) => filterCost(e.target.value)}
        >
          <option value="">Any maximum</option>
          <option value="free">No cost</option>
          <option value="small">$0.01 to $5</option>
          <option value="large">Over $5</option>
        </select>
        {filtered && <button onClick={reset}>Clear filters</button>}
      </div>
      {filtered && !(tab === 'History' ? decisions : rows).length ? (
        <section className="panel">
          <Empty heading="No matches" detail="Try a different permission, age or cost range." />
        </section>
      ) : tab === 'History' ? (
        <section className="panel">
          {view.controls}
          {view.slice(decisions).map(({ e, t, n }) => (
            <button
              className="plain reviewlist"
              key={t.spec.id + ':' + n}
              onClick={() => {
                open({ kind: 'log', task: t, action: String(n + 1) })
              }}
            >
              <Mark name={t.skills[0].name} />
              <span className="truncate">
                <strong>
                  {taskName(t)} · #{n + 1}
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
          {!history.length && data.inbox.incomplete && (
            <Empty
              heading="History unavailable"
              detail="Some tasks could not be read. Refresh after checking the task files."
            />
          )}
          {!history.length && !data.inbox.incomplete && (
            <Empty
              heading="No decisions yet"
              detail="Approval decisions and policy denials will appear here."
            />
          )}
        </section>
      ) : (
        <section className="panel">
          {view.controls}
          {view.slice(rows.sort((a, b) => b.since - a.since)).map((r) => {
            const t = tasks.get(r.task)!,
              a = t.history[r.event - 1].action
            if (a.op !== 'request') return null
            return (
              <button
                key={t.spec.id + ':' + r.event}
                className="plain reviewlist"
                onClick={() => {
                  open({ kind: tab === 'Review' ? 'review' : 'money', row: r, task: t })
                }}
              >
                <ActionMark permission={a.permission} />
                <span className="truncate">
                  <strong>{taskName(t)}</strong>
                  <small>
                    #{r.event} · {label(a.permission)} · {a.tool}
                  </small>
                  <small className="reviewTarget">
                    {['publish', 'send'].includes(a.permission) && <b>External · </b>}
                    <bdi>{a.target}</bdi>
                  </small>
                </span>
                <span className="end">
                  <b>{money(r.ceiling_cents)}</b>
                  <small>
                    {r.need === 'approval'
                      ? 'Maximum'
                      : r.need === 'incident'
                        ? 'Held · overrun'
                        : 'Held'}
                  </small>
                  {r.need === 'approval' && BigInt(r.ceiling_cents) > 0n && (
                    <small className="afterCost">
                      {BigInt(r.ceiling_cents) > BigInt(t.available)
                        ? 'Over budget'
                        : money(BigInt(t.available) - BigInt(r.ceiling_cents)) + ' left'}
                    </small>
                  )}
                </span>
                <small>{ago(r.since)}</small>
                <span className="pillbtn">
                  {tab === 'Review' ? 'Review' : 'Check cost'}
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
                    ? 'Requests that need your permission will appear here.'
                    : 'After you approve a cost, enter the final amount here.'
                }
              />
            ))}
        </section>
      )}
    </>
  )
}

const restriction: Record<string, string> = {
  review_required: 'Review required',
  budget_exceeded: 'Budget exceeded',
  closed: 'Task closed',
  tool_missing: 'Tool unavailable',
  task_missing_permission: 'Task permission missing',
  skill_missing_permission: 'Skill permission missing',
  spend_missing: 'Spending is not allowed',
  skill_cost_limit: 'Above the skill’s limit',
  incident_open: 'Resolve the cost overrun first',
  granted: 'No approval needed',
}
type Explanation = {
  task: string
  event: number
  current: Decision
  original: Decision
  intervening: number[]
  revision: number
  pending: boolean
}

function DecisionBox({
  d,
  original,
  history = false,
}: {
  d: Decision
  original?: Decision
  history?: boolean
}) {
  const canProceed = ['pending', 'allowed'].includes(d.verdict)
  const paid = BigInt(d.requested_cents) > 0n
  return (
    <div className="panel decision">
      <div className="between">
        <Status value={d.verdict} />
        <b>{restriction[d.rule] || label(d.rule)}</b>
      </div>
      {history ? (
        <small>
          What the same request would mean today. Your recorded decision stays unchanged.
        </small>
      ) : canProceed && paid ? (
        <p>
          {d.verdict === 'pending' ? 'Approval would hold' : 'This request would hold'} up to{' '}
          {money(d.requested_cents)} until the final cost is recorded.
        </p>
      ) : canProceed ? (
        <p>No money will be held for this request.</p>
      ) : (
        <p>This request cannot go ahead. The balance stays the same.</p>
      )}
      {original && (
        <div className="two decisionPair">
          {[original, d].map((item, i) => (
            <div key={i}>
              <strong>{i ? 'Today' : 'When requested'}</strong>
              <Status value={item.verdict} />
              <small>{restriction[item.rule] || label(item.rule)}</small>
              <p>
                {money(item.available_cents)} available · {money(item.after_cents)} after
              </p>
            </div>
          ))}
        </div>
      )}
      <div className="facts">
        {[
          ...(original ? [['At request', original.available_cents]] : []),
          ['Available now', d.available_cents],
          ['Maximum', d.requested_cents],
          BigInt(d.shortfall_cents) > 0n
            ? ['Short by', d.shortfall_cents]
            : ['After', d.after_cents],
        ].map(([name, v]) => (
          <div key={name}>
            <small>{name}</small>
            <b>{money(v)}</b>
          </div>
        ))}
      </div>
      {original && (
        <small>
          Originally · {restriction[original.rule] || label(original.rule)} ·{' '}
          {money(original.after_cents)} after
        </small>
      )}
      <small>
        {d.task_grant && d.skill_grant
          ? 'The task and skill both allow this action.'
          : !d.task_grant
            ? 'The task does not allow this action.'
            : 'The skill does not allow this action.'}
        {paid &&
          (d.spend_grant ? ' Both allow spending.' : 'Spending requires permission from both.')}
      </small>
    </div>
  )
}

function Changes({ t, events }: { t: Task; events: number[] }) {
  if (!events.length) return <small>No task activity since this request.</small>
  return (
    <details>
      <summary>
        Since this request · {events.length} {events.length === 1 ? 'update' : 'updates'}
      </summary>
      {events.map((n) => {
        const e = t.history[n - 1]
        if (!e) return null
        return (
          <div className="logitem" key={n}>
            <small>
              #{n} · {date(e.unix_seconds)} · {recordName(kind(e.action))}
            </small>
            <p>{describe(e.action)}</p>
          </div>
        )
      })}
    </details>
  )
}

function DecisionHistory({ t, n }: { t: Task; n: number }) {
  const { open, taskName, skillName } = useCenter()
  const id = requestNumber(t, n)
  const req = t.history[id - 1]
  const decision = t.history[n - 1]
  const [explanation, setExplanation] = useState<Explanation>()
  const [problem, setProblem] = useState('')
  useEffect(() => {
    let active = true
    api<Explanation>({ op: 'explain', id: t.spec.id, event: id })
      .then((result) => {
        if (!active) return
        if (
          result.task !== t.spec.id ||
          result.event !== id ||
          result.revision !== t.history.length ||
          result.current.available_cents !== t.available
        ) {
          setProblem(
            'The task or balance changed. Close this window and refresh to compare amounts.',
          )
        } else setExplanation(result)
      })
      .catch((e) => {
        if (active) setProblem(e.message)
      })
    return () => {
      active = false
    }
  }, [id, t])
  return (
    <Overlay name="Decision details">
      <div className="dialogbody">
        <h3>{taskName(t)}</h3>
        {req?.action.op === 'request' && decision ? (
          <>
            <small>
              Request #{id} · {skillName(req.action.skill)} · {date(req.unix_seconds)}
            </small>
            <div className="requestSummary">
              <ActionMark permission={req.action.permission} />
              <div>
                <strong>
                  {label(req.action.permission)} with {req.action.tool} ·{' '}
                  {money(req.action.ceiling_cents)} max
                </strong>
                <code>{req.action.target}</code>
              </div>
            </div>
            <div>
              <div className="between">
                <b>Decision #{n}</b>
                <Status
                  value={
                    decision.action.op === 'reject'
                      ? 'Rejected'
                      : decision.verdict === 'allowed'
                        ? 'Approved'
                        : decision.verdict || 'Denied'
                  }
                />
              </div>
              <small>{date(decision.unix_seconds)}</small>
              {(decision.action.op === 'approve' || decision.action.op === 'reject') && (
                <p>{decision.action.reason}</p>
              )}
            </div>
            {explanation ? (
              <>
                <DecisionBox d={explanation.current} original={explanation.original} history />
                <Changes t={t} events={explanation.intervening} />
              </>
            ) : problem ? (
              <ErrorBox error={problem} />
            ) : (
              <small role="status">Comparing balances…</small>
            )}
          </>
        ) : (
          <ErrorBox error="The request is unavailable. Refresh this task and try again." />
        )}
        <button onClick={() => open({ kind: 'task', task: t })}>
          Open task <ArrowRight />
        </button>
      </div>
    </Overlay>
  )
}

function settlement(amount: string, held: string, overrun: boolean, incident: boolean) {
  if (!amount.trim()) return { error: '', released: null }
  try {
    const actual = BigInt(cents(amount))
    if (actual > 18446744073709551615n)
      return { error: 'This amount is too large. Check the cost and try again.', released: null }
    const released = BigInt(held) - actual
    if (overrun && released >= 0n)
      return {
        error: 'The cost fits the amount held. Choose “Settle actual cost” instead.',
        released: null,
      }
    if (!overrun && released < 0n)
      return {
        error: incident
          ? 'The corrected cost must fit the approved maximum.'
          : 'The cost exceeds the amount held. Choose “Report an overrun” above.',
        released: null,
      }
    return { released, error: '' }
  } catch {
    return {
      error: 'Enter a positive amount or zero, with up to two decimal places.',
      released: null,
    }
  }
}

export function TaskAction({ m }: { m: Modal }) {
  const { commit, data, taskName, skillName } = useCenter()
  const t = m.task!,
    r = m.row,
    req = r ? t.history[r.event - 1].action : null
  const [key] = useState(receipts)
  const [choice, choose] = useState('')
  const [creditFor, creditTask] = useState('')
  const [unknown, setUnknown] = useState(false)
  const [amount, setAmount] = useState('')
  const [explanation, setExplanation] = useState<Explanation>()
  const [preview, setPreview] = useState<{ args: string[]; current: Decision } | null>(null)
  const [reason, setReason] = useState(''),
    [failure, fail] = useState('')
  const [skill, setSkill] = useState(t.skills[0].name)
  const p = t.skills.find((p) => p.name === skill)!
  const send = (verb: string, args: string[], message = 'Event recorded') =>
    commit(eventBody(t, verb, args, key), message)
  const stale = data.tasks.find((x) => x.spec.id === t.spec.id)
  const changed =
    !stale ||
    stale.funding !== t.funding ||
    stale.history.length !== t.history.length ||
    stale.available !== t.available
  useEffect(() => {
    if (m.kind !== 'review') return
    let active = true
    api<Explanation>({
      op: 'explain',
      id: t.spec.id,
      event: r!.event,
    })
      .then((v) => {
        if (!active) return
        if (
          !v.pending ||
          v.task !== t.spec.id ||
          v.event !== r!.event ||
          v.revision !== t.history.length ||
          v.current.available_cents !== t.available
        )
          fail('The request changed. Close this review and refresh.')
        else {
          setExplanation(v)
          setPreview({ args: [], current: v.current })
        }
      })
      .catch((e) => {
        if (active) fail(e.message)
      })
    return () => {
      active = false
    }
  }, [m.kind, t, r])
  if (m.kind === 'refund') {
    const credits = refundable(t)
    const id = Number(creditFor || credits[0]?.[0])
    const max = credits.find(([n]) => n === id)?.[1] || 0n
    let valid = false
    try {
      const n = BigInt(cents(amount))
      valid = n > 0n && n <= max
    } catch {}
    return (
      <Overlay name="Record a credit">
        <Form
          button="Confirm recorded credit"
          disabled={changed || !valid || !reason.trim()}
          submit={() =>
            send('refund', [String(id), cents(amount), reason.trim()], 'Credit recorded')
          }
        >
          <h3>{taskName(t)}</h3>
          <Field name="Original charge">
            <select value={id} onChange={(e) => creditTask(e.target.value)}>
              {credits.map(([n, v]) => (
                <option value={n} key={n}>
                  #{n} · {money(v)} · {t.history[n - 1].action.target}
                </option>
              ))}
            </select>
          </Field>
          <Field name="Credit ($)" hint={'Up to ' + money(max) + ' for this charge.'}>
            <input
              required
              value={amount}
              inputMode="decimal"
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field name="Credit reference or reason">
            <input required value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <small>
            Record only a credit you have received. This reduces excess cost first. Center does not
            request a refund.
          </small>
          {amount && !valid && (
            <ErrorBox error="Enter a positive credit within the remaining charge." />
          )}
          {changed && <ErrorBox error="The charge changed. Refresh and review it again." />}
        </Form>
      </Overlay>
    )
  }
  if (m.kind === 'log') return <DecisionHistory t={t} n={Number(m.action)} />
  if (m.kind === 'start')
    return (
      <Overlay name="Start task">
        <Form
          button="Record start"
          submit={(d) =>
            send('evidence', ['decision', 'Start', value(d, 'reason')], 'Task started')
          }
        >
          <strong>{taskName(t)}</strong>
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
          <strong>{taskName(t)}</strong>
          <fieldset className="formfields" disabled={!!preview}>
            <div className="two">
              <Field name="Skill">
                <select name="skill" value={skill} onChange={(e) => setSkill(e.target.value)}>
                  {t.skills.map((p) => (
                    <option key={p.name} value={p.name}>
                      {skillName(p.name)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field name="Model">
                <select name="role">
                  {roles.map((r) => (
                    <option value={r} key={r}>
                      {roleNames[r]} · {t.spec.routes[r]}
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
            <Field name="Where will this happen?">
              <input name="target" required placeholder="e.g. notes/brief.md" />
            </Field>
            <Field
              name="Maximum cost ($)"
              hint={
                'Skill estimate ' +
                money(p.cost_estimate_cents) +
                ' · Available ' +
                money(t.available)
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
          <small>This records your request. Center won’t run a tool or make a payment.</small>
          {changed && <ErrorBox error="Task changed. Reopen it to review the current version." />}
        </Form>
      </Overlay>
    )
  if (r && req?.op !== 'request')
    return (
      <Overlay name="Request unavailable">
        <div className="dialogbody">
          <ErrorBox error="Close this window and refresh to find the request." />
        </div>
      </Overlay>
    )
  if (r && req?.op === 'request') {
    const review = m.kind === 'review',
      incident = r.need === 'incident'
    const canApprove = preview?.current.verdict === 'pending'
    const group = data.groups.find((g) => g.members.includes(t.spec.id))
    const members = data.tasks.filter((x) => group?.members.includes(x.spec.id))
    const { room, frozen } = pool(members, group?.cap || '0')
    const loss = choice === 'loss'
    const { error, released } = settlement(
      amount,
      r.ceiling_cents,
      choice === 'incident' || loss,
      incident,
    )
    const incidentRecord =
      incident &&
      t.history.find(
        ({ action }) =>
          action.op === 'record' &&
          action.kind === 'incident' &&
          Number(action.args[0]) === r.event,
      )?.action
    return (
      <Overlay
        name={
          review ? 'Review request' : incident ? 'Resolve cost overrun' : 'Record the final cost'
        }
      >
        <Form
          button={
            review
              ? choice === 'reject'
                ? 'Confirm rejection'
                : 'Confirm approval'
              : incident
                ? loss
                  ? 'Confirm excess cost'
                  : 'Resolve incident'
                : choice === 'incident'
                  ? 'Report overrun'
                  : 'Settle reservation'
          }
          danger={choice === 'reject' || loss}
          disabled={
            changed ||
            t.version === 1 ||
            (loss &&
              (!incidentRecord ||
                incidentRecord.op !== 'record' ||
                released === null ||
                BigInt(incidentRecord.args[1]) !== BigInt(r.ceiling_cents) - released)) ||
            (!review && released === null) ||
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
                  loss ? 'loss' : incident ? 'resolve' : choice || 'settle',
                  [
                    String(r.event),
                    cents(value(d, 'amount')),
                    ...(loss ? [value(d, 'evidence')] : []),
                    ...(incident || choice === 'incident' ? [value(d, 'reason')] : []),
                  ],
                  'Reservation updated',
                )
          }
        >
          <div className="between">
            <small>Request #{r.event}</small>
            <Status value={r.need} />
          </div>
          <h3>{taskName(t)}</h3>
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
            {skillName(req.skill)} · {roleNames[req.role]} · {t.spec.routes[req.role]}
          </small>
          {group ? (
            <div className="callout">
              <strong>Shared budget · {group.name}</strong>
              <p>
                {money(group.cap)} limit ·{' '}
                {room < 0n
                  ? money(-room) + (frozen ? ' provisional deficit' : ' deficit')
                  : money(room) + ' after outstanding charges'}
              </p>
              {members.some((x) => Number(x.verify.incidents) > 0) ? (
                <p>Cost review open. New paid requests are paused.</p>
              ) : (
                review &&
                canApprove && (
                  <p>
                    {money(room - BigInt(req.ceiling_cents))} would remain for {members.length}{' '}
                    tasks.
                  </p>
                )
              )}
              <details>
                <summary>See each task’s balance</summary>
                {members.map((x) => (
                  <p key={x.spec.id}>
                    {x.spec.id} · {money(actual(x))} spent · {money(x.held)} held ·{' '}
                    {money(x.available)} available now
                  </p>
                ))}
              </details>
            </div>
          ) : (
            <small>Individual budget · {money(t.spec.budget_cents)} limit</small>
          )}
          {t.spec.constraints.map((s, i) => (
            <div className="line" key={i}>
              <ShieldCheck size={16} />
              {s}
            </div>
          ))}
          {review ? (
            <>
              {explanation ? (
                <>
                  <DecisionBox d={explanation.current} original={explanation.original} />
                  <Changes t={t} events={explanation.intervening} />
                  <div className="insightRow">
                    <h3>Compare decisions</h3>
                    <p>
                      Reject · Keep {money(explanation.current.available_cents)} available. A new
                      attempt needs a new request.
                    </p>
                    {canApprove && (
                      <p>
                        Approve once · Leave {money(explanation.current.after_cents)} available.
                        {group && ' A hold also reduces shared funds.'}
                        {['send', 'publish', 'delete'].includes(req.permission) &&
                          ' Check the exact destination and contents. The outside action may be irreversible.'}
                        {t.work.waiting.length > 0 && ' Unfinished dependencies remain.'}
                      </p>
                    )}
                  </div>
                </>
              ) : (
                !failure && <small role="status">Checking this request…</small>
              )}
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
                <textarea
                  required
                  value={reason}
                  rows={2}
                  onChange={(e) => setReason(e.target.value)}
                />
              </Field>
              <small>This records a decision only. No external action will run.</small>
            </>
          ) : (
            <>
              {incidentRecord && incidentRecord.op === 'record' && (
                <p className="callout">
                  Reported cost {money(incidentRecord.args[1])} · {incidentRecord.args[2]}
                </p>
              )}
              {incident && (
                <Field name="Resolution">
                  <select value={choice || 'resolve'} onChange={(e) => choose(e.target.value)}>
                    <option value="resolve">Correct the charge within the limit</option>
                    <option value="loss">Confirm the full charge as reported</option>
                  </select>
                </Field>
              )}
              {loss && (
                <Field name="Evidence for this charge">
                  <input required name="evidence" placeholder="Receipt or statement reference" />
                </Field>
              )}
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
                  loss
                    ? 'Enter the reported amount exactly. The excess remains visible until credited.'
                    : incident
                      ? 'The corrected amount must fit the approved maximum.'
                      : 'Enter zero only after cancellation is confirmed.'
                }
              >
                <input
                  name="amount"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                />
              </Field>
              <div aria-live="polite">
                {error ? (
                  <ErrorBox error={error} />
                ) : released === null ? (
                  <small>
                    {money(r.ceiling_cents)} held · {money(t.available)} available now
                  </small>
                ) : released < 0n ? (
                  <p className="callout">
                    {money(-released)} over the approved amount.{' '}
                    {loss
                      ? 'Records the full paid cost without increasing the approved limit.'
                      : 'The hold stays in place and new paid requests pause until this is resolved.'}
                  </p>
                ) : incident ||
                  BigInt(t.loss) > 0n ||
                  members.some((x) => Number(x.verify.incidents) > 0 || BigInt(x.loss) > 0n) ? (
                  <p>
                    {money(released)} released. Available funds will be recalculated after
                    reconciliation.
                  </p>
                ) : (
                  <div className="facts costPreview">
                    <div>
                      <small>Held now</small>
                      <b>{money(r.ceiling_cents)}</b>
                    </div>
                    <div>
                      <small>Released</small>
                      <b>{money(released)}</b>
                    </div>
                    <div>
                      <small>Available after</small>
                      <b>{money(BigInt(t.available) + released)}</b>
                    </div>
                  </div>
                )}
              </div>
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
                ? 'This older task is read-only. Upgrade a copy before recording changes.'
                : changed
                  ? 'This task changed. Close this window and review it again.'
                  : failure
            }
          />
        </Form>
      </Overlay>
    )
  }
  const { waiting, incomplete } = plans(data)(t.spec.id)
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
            return send(
              'stop',
              [finish, value(d, 'feedback'), value(d, 'revisit')],
              'Task ' + finish,
            )
          const metrics = [
            unknown ? (shipped ? '?' : '0') : value(d, 'minutes'),
            value(d, 'stars'),
            value(d, 'feedback'),
          ]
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
          return send(
            'outcome',
            [finish, cents(value(d, 'revenue')), ...metrics],
            'Shipment recorded',
          )
        }}
      >
        <strong>{taskName(t)}</strong>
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
                      {statusLabel(v)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {shipped && (
              <div className="two">
                <Field name="When was this measured?">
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
              <>
                {!shipped && (!!waiting.length || !!incomplete) && (
                  <p className="callout">
                    This plan has {incomplete} open subtasks and {waiting.length} unfinished
                    dependencies. Recording shipment leaves those visible in the plan.
                  </p>
                )}
                <label className="timeUnknown">
                  <input
                    type="checkbox"
                    checked={unknown}
                    onChange={(e) => setUnknown(e.target.checked)}
                  />{' '}
                  Time unknown
                </label>
                <small>
                  {unknown
                    ? 'Exclude this result from hourly earnings.'
                    : shipped
                      ? 'Measured zero minutes includes the net result in the hourly total.'
                      : 'Zero on first shipment means time unknown. Use Update outcome to record a measured zero.'}
                </small>
                <div className="two">
                  {['Revenue ($)', 'Active minutes', 'Stars (0–5)'].map((v, i) => (
                    <Field name={v} key={v}>
                      <input
                        name={['revenue', 'minutes', 'stars'][i]}
                        disabled={i === 1 && unknown}
                        required
                        type="number"
                        step={i ? 1 : 0.01}
                        min="0"
                        max={i === 2 ? 5 : undefined}
                      />
                    </Field>
                  ))}
                </div>
              </>
            ) : (
              <Field name="When to revisit">
                <input required name="revisit" />
              </Field>
            )}
            <Field name={finish === 'shipped' ? 'Feedback' : 'Reason'}>
              <input required name="feedback" />
            </Field>
            <p className="callout">
              {t.verify.readiness === 'verified'
                ? 'Selected checks passed.'
                : 'Review the outstanding checks before closing.'}{' '}
              Recording an outcome does not publish work or override checks.
            </p>
          </>
        )}
      </Form>
    </Overlay>
  )
}
