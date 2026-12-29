import { useState } from 'react'
import {
  api,
  actual,
  Task,
  TaskSelect,
  money,
  cents,
  dollars,
  perms,
  roles,
  roleNames,
  useCenter,
  Field,
  ErrorBox,
  label,
} from './core'
import { lookup } from './Planning'
import { signature } from './Intake'
type Replay = {
  mode: string
  frozen: boolean
  notes: string[]
  omissions: string[]
  skipped: number
  sharedGaps: string[]
  totals: {
    id: string
    pending: number[]
    loss: string
    incidents: string
    spent: string
    held: string
    available: string
    estimate: string
    short: string
  }[]
  rows: {
    id: string
    event: number
    original: string
    verdict: string
    rule: string
    route: string
  }[]
}
export function Simulation({ t }: { t: Task }) {
  const { data, open } = useCenter()
  const plan = lookup(data.planning.plan, t.spec.id)
  const [role, pick] = useState<(typeof roles)[number]>('local')
  const [mode, modeChange] = useState('history')
  const [reply, show] = useState<Replay>()
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const signatures = new Set(t.skills.map(signature))
  const choices = [
    ...new Map(
      [...data.packs, ...data.skillsHistory, ...data.tasks.flatMap((x) => x.skills)]
        .filter((p) => t.skills.some((s) => s.name === p.name) && !signatures.has(signature(p)))
        .map((p) => [signature(p), p]),
    ).values(),
  ]
  const tasks = new Map(data.tasks.map((t) => [t.spec.id, t]))
  const gap =
    reply?.sharedGaps.some((g) => BigInt(g) > 0n) ||
    reply?.totals.some((row) => BigInt(row.short) > 0n)
  return (
    <div className="workStack">
      <section className="panel workStack">
        <div className="toolbar">
          <h2>Replay past requests</h2>
          <TaskSelect tasks={data.tasks} />
        </div>
        <p>
          Try different rules in a temporary copy. Only recorded decisions and costs are replayed.
          Route changes are labels. No model runs, tools or payments.
        </p>
        <form
          className="workStack"
          onChange={(e) => {
            const name = e.target.getAttribute('name')
            if (name !== 'mode' && name !== 'scope') modeChange('proposed')
            show(undefined)
            fail('')
          }}
          onSubmit={async (e) => {
            e.preventDefault()
            wait(true)
            fail('')
            show(undefined)
            try {
              const d = new FormData(e.currentTarget)
              show(
                await api<Replay>({
                  op: 'simulate',
                  mode,
                  funding: t.funding,
                  id: t.spec.id,
                  revision: t.history.length,
                  balance: t.available,
                  scope: d.get('scope'),
                  cap: cents(String(d.get('cap'))),
                  role,
                  route: String(d.get('route')).trim(),
                  skill: choices[Number(d.get('skill'))],
                  gates: d.getAll('gate'),
                }),
              )
            } catch (e) {
              fail((e as Error).message)
            } finally {
              wait(false)
            }
          }}
        >
          <fieldset className="workStack" disabled={busy}>
            <Field name="Replay rules">
              <select
                name="mode"
                value={mode}
                onChange={(e) => {
                  modeChange(e.target.value)
                  if (e.target.value === 'history') {
                    e.target.form?.reset()
                    pick('local')
                  }
                }}
              >
                <option value="history">History · as recorded</option>
                <option value="proposed">Apply settings from the beginning</option>
              </select>
            </Field>
            <small>
              {mode === 'history'
                ? 'Uses verified decisions and the original timing of shared budgets. Editing a setting switches to a comparison.'
                : 'Replays requests with shared budgets from day one. Choose History to discard edits.'}
            </small>
            <div className="two">
              <Field name="Replay scope">
                <select name="scope">
                  <option value="task">This task</option>
                  {plan?.project && <option value="project">Project · {plan.project}</option>}
                  {plan?.project && plan.milestone && (
                    <option value="milestone">Milestone · {plan.milestone}</option>
                  )}
                </select>
              </Field>
              <Field name="Task limit ($)">
                <input
                  name="cap"
                  required
                  inputMode="decimal"
                  defaultValue={dollars(t.spec.budget_cents)}
                />
              </Field>
            </div>
            <Field name="Skill for this task">
              <select name="skill">
                <option value="-1">Keep assigned versions</option>
                {choices.map((p, i) => (
                  <option key={i} value={i}>
                    {p.name} · {p.metadata?.version || 'Unversioned'} · {p.purpose} · #{i + 1}
                  </option>
                ))}
              </select>
            </Field>
            <div className="two">
              <Field name="Role">
                <select value={role} onChange={(e) => pick(e.target.value as typeof role)}>
                  {roles.map((r) => (
                    <option key={r} value={r}>
                      {roleNames[r]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field name="New route for this scope">
                <input
                  name="route"
                  placeholder={'Keep original · ' + t.spec.routes[role]}
                  maxLength={128}
                />
              </Field>
            </div>
            <strong>Require extra review across this scope</strong>
            <div className="choices">
              {perms.map((p) => (
                <label key={p}>
                  <input type="checkbox" name="gate" value={p} /> {label(p)}
                </label>
              ))}
            </div>
            <small>
              Existing approval gates stay in place. Other tasks keep their limits and skills.
              Requests that newly need approval wait for review.
            </small>
            <div className="actions">
              <button className="primary">{busy ? 'Replaying…' : 'Run simulation'}</button>
            </div>
          </fieldset>
        </form>
        <ErrorBox error={error} />
      </section>
      {reply && (
        <section className="panel workStack" aria-live="polite">
          <h3>{reply.mode === 'history' ? 'Verified history' : 'Comparison from the beginning'}</h3>
          {reply.notes.map((n, i) => (
            <small key={i}>{n}</small>
          ))}
          {reply.omissions.map((n) => (
            <small key={n}>{n}</small>
          ))}
          <h2>
            {reply.frozen || reply.totals.some((t) => Number(t.incidents))
              ? 'Open cost dispute · estimates provisional'
              : gap
                ? 'Estimated costs exceed a limit'
                : reply.totals.some((x) => !x.estimate)
                  ? 'Cost estimates incomplete'
                  : 'Estimates fit the proposed limits'}
          </h2>
          <small>
            Forecast uses the higher of the plan estimate and spending plus holds, replacing
            disputed holds with reported charges. This tests budget fit only. {reply.skipped}{' '}
            follow-up events skipped.
          </small>
          {reply.sharedGaps
            .filter((g) => BigInt(g) > 0n)
            .map((g, i) => (
              <p key={i}>Shared budget short by {money(g)}</p>
            ))}
          {reply.totals.map((x) => (
            <div key={x.id} className="workLine">
              <button
                className="link"
                onClick={() => open({ kind: 'task', task: tasks.get(x.id) })}
              >
                {x.id}
              </button>
              <p>
                {reply.mode === 'proposed' && (
                  <>Recorded {money(actual(tasks.get(x.id)!))} spent · Simulated </>
                )}
                {money(x.spent)} spent ({money(x.loss)} excess), {x.pending.length} pending,{' '}
                {money(x.held)} held, {money(x.available)} free ·{' '}
                {x.estimate ? money(x.estimate) + ' estimated' : 'No estimate'}{' '}
                {BigInt(x.short) > 0n && ' · Short ' + money(x.short)}
              </p>
            </div>
          ))}
          <h3>Decisions · {reply.rows.length}</h3>
          {reply.rows.map((r) => (
            <div className="workLine" key={r.id + '/' + r.event}>
              <span>
                {r.id} #{r.event} · {r.route}
              </span>
              <strong>
                {reply.mode === 'proposed' && label(r.original) + ' → '}
                {label(r.verdict)} {r.rule && ' · ' + label(r.rule)}
              </strong>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
