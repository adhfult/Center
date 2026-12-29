import { Insight } from './Insight'
import { actual } from './core'
import { useState, useRef, useEffect } from 'react'
import { ArrowRight, ListChecks, Search } from 'lucide-react'
import {
  api,
  ErrorBox,
  Overlay,
  Task,
  useCenter,
  money,
  status,
  sum,
  title,
  catalog,
  testDescription,
  Row,
  recordName,
  isActive,
} from './core'
import { lookup, plans } from './Planning'

type Origin = { source: 'local' | 'guide'; model: string; revision: number; version: string }
type Advice = {
  skill: string
  steps: string[]
  omitted: string[]
  warnings: string[]
  version: string
  timing: Timing
}
const seconds = (ms: number | null) => (ms === null ? 'unknown' : (ms / 1000).toFixed(1) + 's')
function Checklist({ task, steps, origin }: { task: Task; steps: string[]; origin: Origin }) {
  const { data, commit } = useCenter()
  const [selected, set] = useState<string[]>([])
  const [confirm, review] = useState(false)
  const [error, fail] = useState('')
  const [saving, busy] = useState(false)
  const original = lookup(data.planning.plan, task.spec.id)
  const plan = original || {
    project: '',
    milestone: '',
    steps: [],
    depends: [],
    due: '',
    estimate: '',
  }
  const options = [...new Set(steps.map((s) => s.trim()))].filter(
    (s) => s.length && s.length <= 240 && !plan.steps.some((p) => p.title === s),
  )
  async function save() {
    busy(true)
    try {
      await commit(
        {
          op: 'planning',
          kind: 'plan',
          name: task.spec.id,
          revision: data.planning.revision,
          value: {
            ...plan,
            steps: [...plan.steps, ...selected.map((title) => ({ title, done: false, origin }))],
          },
        },
        'Added the selected subtasks to your plan',
      )
    } catch (e) {
      fail((e as Error).message)
      busy(false)
    }
  }
  return (
    <section className="guideSection">
      <h3>Proposed subtasks</h3>
      {options.length ? (
        <>
          {confirm ? (
            <ol>
              {selected.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          ) : (
            options.map((s) => (
              <label key={s} className="guideStep">
                <input
                  type="checkbox"
                  checked={selected.includes(s)}
                  onChange={() => {
                    review(false)
                    set(selected.includes(s) ? selected.filter((x) => x !== s) : [...selected, s])
                  }}
                />{' '}
                {s}
              </label>
            ))
          )}
          <small>
            Adding steps only updates your checklist. Your budget, permissions and acceptance tests
            stay unchanged.
          </small>
          {confirm ? (
            <div className="actions">
              <button disabled={saving} onClick={() => review(false)}>
                Go back
              </button>
              <button disabled={saving} className="primary" onClick={save}>
                Add {selected.length} to plan
              </button>
            </div>
          ) : (
            <button disabled={!selected.length} onClick={() => review(true)}>
              Review selected steps
            </button>
          )}
          <ErrorBox error={error} />
        </>
      ) : (
        <p>There are no new steps to add.</p>
      )}
    </section>
  )
}

function SavedSuggestions({ task }: { task: Task }) {
  const { data, commit } = useCenter()
  const plan = lookup(data.planning.plan, task.spec.id)
  const [removing, setRemoving] = useState<number>()
  const [saving, setSaving] = useState(false)
  const [error, fail] = useState('')
  if (!plan?.steps.some((step) => step.origin)) return null
  async function remove(index: number) {
    if (!plan) return
    setSaving(true)
    try {
      await commit(
        {
          op: 'planning',
          kind: 'plan',
          name: task.spec.id,
          revision: data.planning.revision,
          value: { ...plan, steps: plan.steps.filter((_, i) => i !== index) },
        },
        'Removed the selected step from your plan',
      )
    } catch (e) {
      fail((e as Error).message)
      setSaving(false)
    }
  }
  return (
    <details className="guideSection">
      <summary>Saved suggestions ({plan.steps.filter((s) => s.origin).length})</summary>
      <small>These are the current checklist entries. You can edit them in the task plan.</small>
      {plan.steps.map(
        ({ title, done, origin }, i) =>
          origin && (
            <div key={i}>
              <strong>{title}</strong>
              <p>
                {done ? 'Done' : 'Open'} ·{' '}
                {origin.source === 'guide' ? 'Offline guide' : 'Local model · ' + origin.model} ·
                Guide v{origin.version} · Task revision {origin.revision}
                {origin.revision !== task.history.length ? ' · Task changed since review' : ''}
              </p>
              {removing === i ? (
                <div className="actions">
                  <button disabled={saving} onClick={() => setRemoving(undefined)}>
                    Keep step
                  </button>
                  <button disabled={saving} onClick={() => remove(i)}>
                    Confirm removal
                  </button>
                </div>
              ) : (
                <button disabled={saving} onClick={() => setRemoving(i)}>
                  Remove step
                </button>
              )}
            </div>
          ),
      )}
      <ErrorBox error={error} />
    </details>
  )
}

type Timing = { stage: string; first_ms: number | null; elapsed_ms: number; deadline_s: number }
type PolicyPreview = {
  policy: {
    grants: { skill: string; tool: string; actions: string[] }[]
    one_time_approval: string[]
    missing_external_grants: string[]
  }
  limitations: string[]
  requirements: { id: string; max_words?: string }[]
}
function ModelGuide({ task: t }: { task: Task }) {
  const { data } = useCenter()
  const [context, preview] = useState<PolicyPreview>()
  const [include, select] = useState<string[]>([])
  const [result, show] = useState<Advice>()
  const [waiting, set] = useState(false)
  const [error, fail] = useState('')
  const [progress, report] = useState<Timing>()
  const current = useRef('')
  const fields = [
    { key: 'goal', name: 'Goal', text: t.spec.goal },
    ...t.spec.constraints.map((text, i) => ({
      key: 'constraint.' + (i + 1),
      name: 'Constraint ' + (i + 1),
      text,
    })),
    ...t.verify.criteria.map((r) => ({
      key: 'label.' + r.criterion,
      name: 'Requirement ' + r.criterion,
      text: r.label,
    })),
    ...(t.spec.required_tests?.tests || [])
      .filter((r) => r.method !== 'max_words')
      .map((r) => ({
        key: 'expected.' + r.criterion,
        name: 'Exact text for ' + r.criterion,
        text: r.expected,
      })),
  ]
  function cancel() {
    const job = current.current
    if (!job) return
    current.current = ''
    set(false)
    report(undefined)
    fail('Suggestion cancelled. No changes were saved.')
    api({ op: 'adviceCancel', job }).catch(() =>
      fail('Center could not confirm cancellation. The local model may still be running.'),
    )
  }
  useEffect(
    () => () => {
      const job = current.current
      current.current = ''
      if (job) void api({ op: 'adviceCancel', job }).catch(() => {})
    },
    [],
  )
  async function ask() {
    set(true)
    fail('')
    report(undefined)
    const snapshot = {
      id: t.spec.id,
      revision: t.history.length,
      balance: t.available,
      funding: t.funding,
      include,
    }
    const job = crypto.randomUUID()
    current.current = job
    let timer: number | undefined
    async function poll() {
      try {
        const state = await api<Timing>({ op: 'adviceStatus', job })
        if (current.current === job && state.stage !== 'idle') report(state)
      } catch {
        /* The original request still reports its outcome. */
      }
      if (current.current === job) timer = window.setTimeout(poll, 1000)
    }
    try {
      if (!context) {
        const payload = await api<PolicyPreview>({ op: 'advicePreview', ...snapshot })
        if (current.current === job) preview(payload)
      } else {
        timer = window.setTimeout(poll, 500)
        const response = await api<Advice>({
          op: 'advise',
          ...snapshot,
          context,
          job,
          confirm: true,
        })
        if (current.current === job) show(response)
      }
    } catch (e) {
      if (current.current === job) {
        fail((e as Error).message)
        preview(undefined)
      }
    } finally {
      window.clearTimeout(timer)
      if (current.current === job) {
        current.current = ''
        set(false)
      }
    }
  }
  return (
    <details
      className="guideSection"
      onToggle={(e) => {
        if (!e.currentTarget.open) cancel()
      }}
    >
      <summary>Local model suggestions · {data.localModel || 'Off'}</summary>
      {!data.localModel ? (
        <p>
          The guide works offline. To ask a model, start Center with <code>--local-model</code> and
          your local llama-server alias. Review each input before sending it.
        </p>
      ) : (
        <>
          <p>
            Ask the model on this computer to rank review steps. It may retain the input. Center
            keeps no chat history. Only steps you choose and confirm enter your plan.
          </p>
          {!result && (
            <details>
              <summary>Optional text to share ({include.length} selected)</summary>
              <p>
                Leave these unchecked to withhold the exact wording. Check each selection for
                private details.
              </p>
              {fields.map(({ key, name, text }) => (
                <label className="guideStep" key={key}>
                  <input
                    type="checkbox"
                    checked={include.includes(key)}
                    disabled={waiting}
                    onChange={(e) => {
                      select(
                        e.target.checked ? [...include, key] : include.filter((k) => k !== key),
                      )
                      preview(undefined)
                      fail('')
                    }}
                  />
                  <span>
                    <strong>{name}</strong> · {text}
                  </span>
                </label>
              ))}
            </details>
          )}
          {context && (
            <>
              <strong>What the model can see</strong>
              <div>
                {context.policy.grants.length ? (
                  context.policy.grants.map(({ skill, tool, actions }) => (
                    <p key={skill + '/' + tool}>
                      {skill} · {tool} · {actions.join(', ')}
                    </p>
                  ))
                ) : (
                  <p>No tools are allowed.</p>
                )}
                <p>
                  Requires approval · {context.policy.one_time_approval.join(', ')} and every
                  positive cost.
                </p>
                {context.policy.missing_external_grants.length > 0 && (
                  <p>Unavailable · {context.policy.missing_external_grants.join(', ')}</p>
                )}
                {context.requirements.map(
                  (r) =>
                    r.max_words && (
                      <p key={r.id}>
                        {r.id} · At most {r.max_words} words.
                      </p>
                    ),
                )}
              </div>
              <div className="callout">
                <div>
                  {context.limitations.map((s) => (
                    <p key={s}>{s}</p>
                  ))}
                </div>
              </div>
              <details open={!result}>
                <summary>Exact task fields</summary>
                <p>{new TextEncoder().encode(JSON.stringify(context)).length.toLocaleString()} bytes of context · Local inference cost unknown</p>
                <pre>{JSON.stringify(context, null, 2)}</pre>
              </details>
            </>
          )}
          {waiting && (
            <>
              <div role="status" className="skeleton">
                {!context
                  ? 'Preparing the preview…'
                  : !progress
                    ? 'Connecting to the model…'
                    : progress.stage === 'generating'
                      ? 'Ranking steps…'
                      : 'Waiting for the first response…'}
              </div>
              {progress && (
                <small>
                  {Math.round(progress.elapsed_ms / 1000)}s elapsed · {progress.deadline_s}s limit
                </small>
              )}
              {context && <button onClick={cancel}>Cancel suggestion</button>}
            </>
          )}
          {!result && !waiting && (
            <button onClick={ask}>
              {context ? 'Send these fields to the local model' : 'Review model input'}
            </button>
          )}
          <ErrorBox error={error} />
          {result && (
            <>
              <h3>Priorities suggested by {data.localModel}</h3>
              <small>
                First response in {seconds(result.timing.first_ms)} · Total{' '}
                {seconds(result.timing.elapsed_ms)}
              </small>
              {result.skill && <p>Suggested skill · {title(result.skill)}</p>}
              {result.warnings.map((s, i) => (
                <p className="callout" key={i}>
                  {s}
                </p>
              ))}
              {result.omitted.length > 0 && (
                <div>
                  <strong>Outside the model’s list</strong>
                  <ul>
                    {result.omitted.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}
              <Checklist
                task={t}
                steps={result.steps}
                origin={{
                  model: data.localModel,
                  source: 'local',
                  version: result.version,
                  revision: t.history.length,
                }}
              />
              <button
                onClick={() => {
                  show(undefined)
                  preview(undefined)
                  select([])
                }}
              >
                Start a new review
              </button>
            </>
          )}
        </>
      )}
    </details>
  )
}

function Brief({ task: t }: { task: Task }) {
  const { data, go, taskName, open, skillName } = useCenter()
  const { plan, waiting, incomplete } = plans(data)(t.spec.id)
  const pending = data.inbox.rows.filter((r) => r.task === t.spec.id && r.need === 'approval')
  const missing = t.verify.criteria.filter((c) => c.status !== 'checked')
  const disputes = t.verify.objections.filter((o) => !o.resolution)
  const demand = sum(pending.map((r) => r.ceiling_cents))
  const used = BigInt(actual(t)) + BigInt(t.held)
  const estimate = plan?.estimate
    ? BigInt(plan.estimate)
    : sum(t.skills.map((p) => p.cost_estimate_cents))
  const possible = used + demand
  const forecast = possible > estimate ? possible : estimate
  const deficit = forecast - used - BigInt(t.available)
  const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || []
  const keys = new Set(words([t.spec.goal, ...t.spec.acceptance].join(' ')))
  const match = catalog(data)
    .map((p) => ({
      p,
      common: [...new Set(words([p.name, p.purpose, ...p.outputs, ...p.tests].join(' ')))].filter(
        (w) => keys.has(w),
      ),
    }))
    .sort((a, b) => b.common.length - a.common.length)[0]
  const ideas = missing.map((c) => {
    const rule = t.spec.required_tests?.tests.find((r) => r.criterion === c.criterion)
    return rule
      ? testDescription(rule)
      : 'Decide how to demonstrate “' + c.label + '” and attach the result.'
  })
  const next = [
    ...waiting.map((id) => 'Check the dependency on ' + id + ' before continuing.'),
    ...disputes.map((o) => 'Review the concern recorded at event #' + o.event + '.'),
    ...(deficit > 0n ? ['Reduce the scope or reconcile outstanding reservations.'] : []),
    ...pending.map(
      (r) => 'Review request #' + r.event + ' and its ' + money(r.ceiling_cents) + ' maximum.',
    ),
    ...t.spec.constraints.map(
      (_, i) => 'Review constraint ' + (i + 1) + ' against the planned work.',
    ),
    ...ideas,
    'Inspect the handoff and record what shipped or why work stopped.',
  ]
  return (
    <div className="guideBody">
      <section className="guideSection">
        <strong>
          {status(t)} · {t.verify.criteria.length - missing.length} of {t.verify.criteria.length}{' '}
          checks passed
        </strong>
        <p>{taskName(t)}</p>
        <small>
          {pending.length} pending requests · {disputes.length} open concerns · {incomplete}{' '}
          unfinished subtasks
        </small>
        <div className="actions">
          <button onClick={() => open({ kind: 'task', task: t })}>Open task</button>
          <button onClick={() => go('Evidence', t.spec.id)}>
            Review evidence <ArrowRight />
          </button>
        </div>
      </section>
      <Insight t={t} />
      <SavedSuggestions task={t} key={data.planning.revision} />
      <details className="guideSection" open={t.spec.constraints.length > 0}>
        <summary>Constraints and permissions</summary>
        {t.spec.constraints.map((c, i) => (
          <p key={i}>
            {i + 1}. {c}
          </p>
        ))}
        {!Object.keys(t.spec.allowed_tools).length && <p>No tools are allowed.</p>}
        {Object.entries(t.spec.allowed_tools).map(([tool, actions]) => (
          <p key={tool}>
            {tool} · {actions.join(', ')}
          </p>
        ))}
        <small>
          Each skill must also allow the tool and action. Approval is required for{' '}
          {[...new Set([...t.spec.approval_gates, 'delete', 'send', 'spend', 'publish'])].join(
            ', ',
          )}{' '}
          and every positive cost.
        </small>
      </details>
      <section className="guideSection">
        <h3>Budget forecast</h3>
        <div className="guideAmounts">
          <div>
            <small>Spent</small>
            <strong>{money(actual(t))}</strong>
          </div>
          <div>
            <small>Reserved</small>
            <strong>{money(t.held)}</strong>
          </div>
          <div>
            <small>Available</small>
            <strong>{money(t.available)}</strong>
          </div>
          <div>
            <small>Projected total</small>
            <strong>{money(forecast)}</strong>
          </div>
        </div>
        <small>
          Uses the higher of the {plan?.estimate ? 'plan estimate' : 'combined skill estimates'} (
          {money(estimate)}) and current commitments plus {money(demand)} in pending requests.
        </small>
        {deficit > 0n && (
          <p className="callout">This scenario exceeds available funds by {money(deficit)}.</p>
        )}
      </section>
      <section className="guideSection">
        <h3>Suggestions for the next brief</h3>
        {match?.common.length ? (
          <p>
            {skillName(match.p.name)} shares these terms with your task ·{' '}
            {match.common.slice(0, 5).join(', ')}.
          </p>
        ) : (
          <p>
            No skill shares a specific term with your goal. Review the skill library before reusing
            this brief.
          </p>
        )}
        {ideas.length ? (
          <ul>
            {ideas.map((idea, i) => (
              <li key={i}>{idea}</li>
            ))}
          </ul>
        ) : (
          <p>Consider an independent check that the result answers the original question.</p>
        )}
      </section>
      {isActive(t) && (
        <Checklist
          task={t}
          steps={next}
          origin={{ source: 'guide', model: 'offline', revision: t.history.length, version: '1' }}
        />
      )}
      {isActive(t) && <ModelGuide task={t} />}
    </div>
  )
}

export function Guide() {
  const { data, selected, taskName, open } = useCenter()
  const [id, choose] = useState(selected || data.tasks[0]?.spec.id)
  const t = data.tasks.find((x) => x.spec.id === id)
  return (
    <Overlay name="Task guide" wide>
      <div className="dialogbody guideBody">
        {data.tasks.length ? (
          <label>
            Choose a task
            <select value={t?.spec.id || ''} onChange={(e) => choose(e.target.value)}>
              {!t && <option value="">Select a task</option>}
              {data.tasks.map((t) => (
                <option key={t.spec.id} value={t.spec.id}>
                  {taskName(t)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
            <p>Create a task to plan your next steps and check its budget.</p>
            <button onClick={() => open({ kind: 'create' })}>
              <ListChecks /> New task
            </button>
          </>
        )}
        {t && (
          <Brief
            task={t}
            key={[t.spec.id, t.history.length, t.available, t.funding, data.planning.revision].join(
              '/',
            )}
          />
        )}
      </div>
    </Overlay>
  )
}

export function SearchHistory({ query }: { query: string }) {
  const { data, open, taskName } = useCenter()
  const [filter, select] = useState('')
  const [report, set] = useState<{ rows: Row[]; total: number; incomplete: boolean }>()
  const [error, fail] = useState('')
  const [busy, working] = useState(false)
  async function search() {
    working(true)
    fail('')
    try {
      set(
        await api<{ rows: Row[]; total: number; incomplete: boolean }>({
          op: 'search',
          query,
          kind: filter,
        }),
      )
    } catch (e) {
      fail((e as Error).message)
    } finally {
      working(false)
    }
  }
  if (!query) return null
  return (
    <div className="guideSection">
      <div className="guideSearch">
        <select
          aria-label="Record type"
          disabled={busy}
          value={filter}
          onChange={(e) => {
            select(e.target.value)
            set(undefined)
          }}
        >
          <option value="">All searchable records</option>
          {['decision', 'approve', 'reject', 'settle', 'proof_source'].map((k) => (
            <option value={k} key={k}>
              {k === 'proof_source' ? 'Public sources' : recordName(k)}
            </option>
          ))}
        </select>
        <button onClick={search} disabled={busy}>
          <Search /> Search history
        </button>
      </div>
      <small>
        Exact text, including capitalization. Private proof captures and linked notes are excluded.
      </small>
      <ErrorBox error={error} />
      <div role="status" aria-atomic="true">
        {report && (
          <strong>
            {report.total} matches in history{report.total > 80 ? ' · first 80 shown' : ''}
            {report.incomplete ? ' · incomplete history' : ''}
          </strong>
        )}
      </div>
      {report?.rows.map((row) => {
        const t = data.tasks.find((x) => x.spec.id === row.task)
        return (
          t && (
            <button
              key={row.task + '-' + row.event}
              className="plain result"
              onClick={() =>
                open({
                  kind: row.rule === 'approve' || row.rule === 'reject' ? 'log' : 'record',
                  task: t,
                  action: String(row.event),
                })
              }
            >
              {taskName(t)} · {recordName(row.rule)} #{row.event} <ArrowRight />
            </button>
          )
        )
      })}
    </div>
  )
}
