import { useState } from 'react'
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

type Advice = { summary: string; skill: string; requirements: string[]; steps: string[] }

function Checklist({ task, steps }: { task: Task; steps: string[] }) {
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
            steps: [...plan.steps, ...selected.map((title) => ({ title, done: false }))],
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

function ModelGuide({ task: t }: { task: Task }) {
  const { data } = useCenter()
  const [context, preview] = useState<object>()
  const [result, show] = useState<Advice>()
  const [waiting, set] = useState(false)
  const [error, fail] = useState('')
  async function ask() {
    set(true)
    fail('')
    const snapshot = { id: t.spec.id, revision: t.history.length, balance: t.available }
    try {
      if (!context) preview(await api<object>({ op: 'advicePreview', ...snapshot }))
      else show(await api<Advice>({ op: 'advise', ...snapshot, context, confirm: true }))
    } catch (e) {
      fail((e as Error).message)
      preview(undefined)
    } finally {
      set(false)
    }
  }
  return (
    <details className="guideSection">
      <summary>Local model suggestions · {data.localModel || 'Off'}</summary>
      {!data.localModel ? (
        <p>
          The guide works offline. To ask a model, start Center with <code>--local-model</code> and
          your local llama-server alias. Review each input before sending it.
        </p>
      ) : (
        <>
          <p>
            Inspect exactly which task fields will go to the model on this computer. The model may
            retain prompts. Its suggestions can be wrong. Center keeps no chat history.
          </p>
          {context && <pre>{JSON.stringify(context, null, 2)}</pre>}
          {waiting && (
            <div role="status" className="skeleton">
              Preparing suggestions…
            </div>
          )}
          {!result && (
            <button disabled={waiting} onClick={ask}>
              {context ? 'Send these fields to the local model' : 'Review model input'}
            </button>
          )}
          <ErrorBox error={error} />
          {result && (
            <>
              <h3>Suggested by {data.localModel}</h3>
              <p>{result.summary}</p>
              {result.skill && <p>Suggested skill · {title(result.skill)}</p>}
              <strong>Consider for your next task</strong>
              <ul>
                {result.requirements.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
              <Checklist task={t} steps={result.steps} />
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
  const used = BigInt(t.spent) + BigInt(t.held)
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
      <section className="guideSection">
        <h3>Budget forecast</h3>
        <div className="guideAmounts">
          <div>
            <small>Spent</small>
            <strong>{money(t.spent)}</strong>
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
      {isActive(t) && <Checklist task={t} steps={next} />}
      <ModelGuide task={t} />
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
        {t && <Brief task={t} key={t.spec.id} />}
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
      {report && (
        <strong>
          {report.total} matches{report.total > 80 ? ' · first 80 shown' : ''}
          {report.incomplete ? ' · incomplete history' : ''}
        </strong>
      )}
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
