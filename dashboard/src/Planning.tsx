import { Rows } from './WorkspaceTools'
import { actual } from './core'
import { useState } from 'react'
import { ArrowRight, CalendarDays, Check, Plus, X } from 'lucide-react'
import {
  api,
  cents,
  dollars,
  ErrorBox,
  Field,
  isActive,
  money,
  Task,
  countLabel,
  useCenter,
  Workspace,
} from './core'

type Step = {
  title: string
  done: boolean
  origin?: { source: 'guide' | 'local'; model: string; revision: number; version: string }
}
type Workflow = {
  project: string
  milestone: string
  estimate: string
  steps: Step[]
}
export type Template = Workflow & { source: string }
export type Plan = Workflow & { due: string; depends: string[] }
export type View = { filter: string; focus: string; q: string; project: string }
export type Planning = {
  version: 1
  revision: number
  plan: Record<string, Plan>
  template: Record<string, Template>
  view: Record<string, View>
  error?: string
}

// IDs and user-chosen names can coincide with properties of Object.prototype.
export function lookup<T>(rows: Record<string, T>, name: string) {
  return Object.hasOwn(rows, name) ? rows[name] : undefined
}
export function plans(data: Workspace) {
  const work = new Map(data.tasks.map((t) => [t.spec.id, t.work]))
  const today = new Date()
  const localDay = (d: Date) =>
    [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, '0'),
      String(d.getDate()).padStart(2, '0'),
    ].join('-')
  const start = localDay(today)
  today.setDate(today.getDate() + 7)
  const end = localDay(today)
  return (id: string) => {
    const plan = lookup(data.planning.plan, id)
    const { waiting, incomplete } = work.get(id) ?? { waiting: [], incomplete: 0 }
    const date = !plan?.due
      ? ''
      : plan.due < start
        ? 'Overdue'
        : plan.due === start
          ? 'Due today'
          : plan.due <= end
            ? 'Due soon'
            : ''
    return { plan, waiting, incomplete, date }
  }
}

export function PlanAlerts() {
  const { data, taskName, open } = useCenter()
  const state = plans(data)
  const issues = data.tasks
    .filter(isActive)
    .map((t) => ({ t, ...state(t.spec.id) }))
    .filter((row) => !!row.date || row.waiting.length)
    .sort((a, b) => (a.plan?.due || 'z').localeCompare(b.plan?.due || 'z'))
  if (data.planning.error) return <ErrorBox error={data.planning.error} />
  if (!issues.length) return null
  return (
    <details className="panel planAlerts">
      <summary>Upcoming or blocked tasks ({issues.length})</summary>
      <Rows items={issues}>
        {({ t, plan, date, waiting }) => (
          <button key={t.spec.id} className="plain" onClick={() => open({ kind: 'task', task: t })}>
            <span>
              <strong>{taskName(t)}</strong>
              <small>
                {[
                  date && date + ' · ' + plan?.due,
                  waiting.length ? 'Waiting on ' + waiting.join(', ') : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </span>
            <ArrowRight size={16} />
          </button>
        )}
      </Rows>
    </details>
  )
}

export function PlanBadge({
  t,
  summary,
}: {
  t: Task
  summary: ReturnType<ReturnType<typeof plans>>
}) {
  const { plan, date, incomplete, waiting } = summary
  if (!plan) return null
  const active = isActive(t)
  return (
    <span className="planBadge">
      {(plan.project || plan.milestone) && (
        <small>{[plan.project, plan.milestone].filter(Boolean).join(' / ')}</small>
      )}
      {active && !!waiting.length && <strong>Waiting on {waiting.join(', ')}</strong>}
      {active && plan.due && (
        <small>
          {date || 'Due'} · {plan.due}
        </small>
      )}
      {!!plan.steps.length && (
        <small>
          {plan.steps.length - incomplete} of {countLabel(plan.steps.length, 'subtask')} done
        </small>
      )}
      {plan.estimate && (
        <small>
          Estimated {money(plan.estimate)} ·{' '}
          {BigInt(actual(t)) > BigInt(plan.estimate) ? 'Over estimate' : 'Within estimate'}
        </small>
      )}
    </span>
  )
}

function useSave() {
  const { data, refresh, notice } = useCenter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async (kind: 'view' | 'template', name: string, value: View | Template | null) => {
    if (!name || busy) return
    if (value && lookup<unknown>(data.planning[kind], name)) {
      setError('That name is already in use. Choose another name.')
      return
    }
    if (!value && !confirm('Remove “' + name + '”? This keeps all tasks.')) return
    setBusy(true)
    setError('')
    try {
      await api({ op: 'planning', revision: data.planning.revision, kind, name, value })
      await refresh()
      notice((kind === 'template' ? 'Workflow' : 'View') + (value ? ' saved' : ' removed'))
      return true
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return { save, busy, error }
}

export function SavedViews({ current, apply }: { current: View; apply: (view: View) => void }) {
  const { data } = useCenter()
  const [name, setName] = useState('')
  const { save, busy, error } = useSave()
  if (data.planning.error) return <ErrorBox error={data.planning.error} />
  const entries = Object.entries(data.planning.view)
  return (
    <details className="savedViews">
      <summary>Saved views{entries.length ? ' (' + entries.length + ')' : ''}</summary>
      <div className="planStack">
        {entries.length ? (
          <div className="actions">
            {entries.map(([title, v]) => (
              <div key={title} className="savedItem">
                <button onClick={() => apply(v)}>{title}</button>
                <button
                  aria-label={'Remove view ' + title}
                  disabled={busy}
                  onClick={() => save('view', title, null)}
                >
                  <X size={16} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <small>Set filters on the board, then save them here for next time.</small>
        )}
        <form
          className="actions"
          aria-busy={busy}
          onSubmit={async (e) => {
            e.preventDefault()
            if (await save('view', name.trim(), { ...current, q: current.q.trim() })) setName('')
          }}
        >
          <input
            required
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            aria-label="View name"
            placeholder="View name"
          />
          <button disabled={busy || !name.trim()}>Save current filters</button>
        </form>
        <ErrorBox error={error} />
      </div>
    </details>
  )
}

export function PlanEditor({ t }: { t: Task }) {
  const { data, commit, taskName, open, close } = useCenter()
  const [revision] = useState(data.planning.revision)
  const [original] = useState(() => lookup(data.planning.plan, t.spec.id))
  const [plan, set] = useState<Plan>(
    original || {
      project: '',
      milestone: '',
      due: '',
      estimate: '',
      depends: [],
      steps: [],
    },
  )
  const [amount, setAmount] = useState(original?.estimate ? dollars(original.estimate) : '')
  const [template, setTemplate] = useState('')
  const [task, setTask] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const saveTemplate = useSave()
  if (data.planning.error) return <ErrorBox error={data.planning.error} />
  const stale = revision !== data.planning.revision
  const { date, waiting } = plans(data)(t.spec.id)
  const tasks = new Map(data.tasks.map((other) => [other.spec.id, other]))
  const blocked = data.tasks.filter((other) =>
    lookup(data.planning.plan, other.spec.id)?.depends.includes(t.spec.id),
  )
  const update = (patch: Partial<Plan>) => set({ ...plan, ...patch })
  const change = (i: number, fields: Partial<Step>) =>
    update({
      steps: plan.steps.map((s, j) => (i === j ? { ...s, ...fields } : s)),
    })
  const submit = async (remove: boolean) => {
    if (remove && !confirm('Remove this task’s plan? The task and all its records stay in place.'))
      return
    setBusy(true)
    setError('')
    try {
      const value = remove
        ? null
        : {
            ...plan,
            project: plan.project.trim(),
            milestone: plan.milestone.trim(),
            steps: plan.steps.map((s) => ({ ...s, title: s.title.trim() })),
            estimate: amount.trim() ? cents(amount.trim()) : '',
          }
      await commit(
        { op: 'planning', revision, name: t.spec.id, kind: 'plan', value },
        remove ? 'Plan removed' : 'Plan saved',
      )
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="planning" open={!!waiting.length && isActive(t)}>
      <summary>Project plan and subtasks{original?.project && ' · ' + original.project}</summary>
      <div className="planStack">
        <small>
          Plans help you coordinate work. Only the task’s original rules control approvals and
          verification.
        </small>
        {original?.estimate && (
          <div className="callout">
            Estimated {money(original.estimate)} · Spent {money(actual(t))} · Held {money(t.held)}
            <br />
            Difference from estimate after holds ·{' '}
            {money(BigInt(original.estimate) - BigInt(actual(t)) - BigInt(t.held))}
          </div>
        )}
        {date && isActive(t) && (
          <strong>
            {date} · {original?.due}
          </strong>
        )}
        {!!blocked.length && (
          <div>
            Needed by{' '}
            {blocked.map((other) => (
              <button
                key={other.spec.id}
                className="link"
                onClick={() => open({ kind: 'task', task: other })}
              >
                {taskName(other)}
              </button>
            ))}
          </div>
        )}
        <form
          aria-busy={busy}
          className="planStack"
          onSubmit={(e) => {
            e.preventDefault()
            submit(false)
          }}
        >
          <div className="two">
            <Field name="Project">
              <input
                maxLength={80}
                value={plan.project}
                onChange={(e) => update({ project: e.target.value })}
              />
            </Field>
            <Field name="Milestone">
              <input
                maxLength={80}
                value={plan.milestone}
                onChange={(e) => update({ milestone: e.target.value })}
              />
            </Field>
            <Field name="Due date">
              <input
                type="date"
                max="9999-12-31"
                value={plan.due}
                onChange={(e) => update({ due: e.target.value })}
              />
            </Field>
            <Field name="Estimated cost ($)">
              <input
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </Field>
          </div>
          <div>
            <strong>Dependencies</strong>
            <small>Tasks stay on the waiting list until each dependency ships.</small>
          </div>
          {plan.depends.map((id) => {
            const other = tasks.get(id)
            return (
              <div className="between" key={id}>
                {other ? (
                  <button
                    type="button"
                    className="link"
                    onClick={() => open({ kind: 'task', task: other })}
                  >
                    {other.work.complete ? 'Shipped and verified' : 'Waiting on'} ·{' '}
                    {taskName(other)}
                  </button>
                ) : (
                  <strong>Unavailable task · {id}</strong>
                )}
                <button
                  type="button"
                  aria-label={'Unlink ' + id}
                  onClick={() => update({ depends: plan.depends.filter((v) => v !== id) })}
                >
                  <X size={16} />
                </button>
              </div>
            )
          })}
          <div className="actions">
            <select aria-label="Dependency" value={task} onChange={(e) => setTask(e.target.value)}>
              <option value="">Choose a task</option>
              {data.tasks
                .filter((o) => o.spec.id !== t.spec.id && !plan.depends.includes(o.spec.id))
                .map((o) => (
                  <option key={o.spec.id} value={o.spec.id}>
                    {taskName(o)}
                  </option>
                ))}
            </select>
            <button
              type="button"
              disabled={!task || plan.depends.length >= 128}
              onClick={() => {
                update({ depends: [...plan.depends, task] })
                setTask('')
              }}
            >
              Add dependency
            </button>
          </div>
          <strong>Subtasks</strong>
          {plan.steps.map((step, i) => (
            <div className="planStep" key={i}>
              <input
                type="checkbox"
                aria-label={'Complete subtask ' + (i + 1)}
                checked={step.done}
                onChange={(e) => change(i, { done: e.target.checked })}
              />
              <input
                aria-label={'Subtask ' + (i + 1)}
                required
                maxLength={240}
                title={
                  step.origin &&
                  'Suggested by ' + step.origin.model + ' at revision ' + step.origin.revision
                }
                value={step.title}
                onChange={(e) => change(i, { title: e.target.value })}
              />
              <button
                type="button"
                aria-label={'Remove subtask ' + (i + 1)}
                onClick={() => update({ steps: plan.steps.filter((_, j) => i !== j) })}
              >
                <X size={16} />
              </button>
            </div>
          ))}
          <div className="actions">
            <button
              type="button"
              disabled={plan.steps.length >= 100}
              onClick={() => update({ steps: [...plan.steps, { title: '', done: false }] })}
            >
              <Plus />
              Add subtask
            </button>
            <button className="primary" disabled={stale || busy}>
              <Check />
              Save plan
            </button>
            {original && (
              <button type="button" disabled={stale || busy} onClick={() => submit(true)}>
                Remove plan
              </button>
            )}
          </div>
          <ErrorBox
            error={stale ? 'Plans changed. Reopen the task to see the current plan.' : error}
          />
        </form>
        <details>
          <summary>Save as a workflow</summary>
          <form
            className="planStack"
            aria-busy={saveTemplate.busy}
            onSubmit={async (e) => {
              e.preventDefault()
              const ok = await saveTemplate.save('template', template.trim(), {
                source: t.spec.id,
                project: original?.project || '',
                milestone: original?.milestone || '',
                estimate: original?.estimate || '',
                steps: original?.steps.map((s) => ({ title: s.title, done: false })) || [],
              })
              if (ok) close()
            }}
          >
            <small>
              Reuse the frozen skills, rules, acceptance tests and saved plan in New task. Save
              edits above first. New tasks start with no grants or budget.
            </small>
            <Field name="Workflow name">
              <input
                required
                maxLength={80}
                value={template}
                onChange={(e) => setTemplate(e.target.value)}
              />
            </Field>
            <div>
              <button disabled={!template.trim() || saveTemplate.busy || stale}>
                Save workflow
              </button>
            </div>
            <ErrorBox error={saveTemplate.error} />
          </form>
        </details>
      </div>
    </details>
  )
}

export function WorkflowPicker({ choose }: { choose: (t: Task, template: Template) => void }) {
  const { data } = useCenter()
  const { save, busy, error } = useSave()
  const [name, set] = useState('')
  const template = lookup(data.planning.template, name)
  const t = data.tasks.find((task) => task.spec.id === template?.source)
  const keys = Object.keys(data.planning.template)
  if (!keys.length) return null
  return (
    <details>
      <summary>Start from a workflow</summary>
      <div className="planStack">
        <Field name="Saved workflow">
          <select aria-label="Saved workflow" value={name} onChange={(e) => set(e.target.value)}>
            <option value="">Choose a workflow</option>
            {keys.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </Field>
        {template && (
          <>
            <small>
              {t
                ? 'From ' +
                  t.spec.id +
                  ' · ' +
                  countLabel(t.skills.length, 'skill') +
                  ' · ' +
                  countLabel(template.steps.length, 'subtask')
                : 'The original task is unavailable.'}
            </small>
            {t && (
              <details>
                <summary>
                  Preview workflow · {t.work.complete ? 'Verified delivery' : 'Delivery unverified'}
                </summary>
                <p>{t.spec.goal}</p>
                <ol>
                  {template.steps.map((step, i) => (
                    <li key={i}>{step.title}</li>
                  ))}
                </ol>
                <small>
                  {template.milestone || 'No milestone'} ·{' '}
                  {template.estimate ? money(template.estimate) + ' estimated' : 'No estimate'}
                </small>
              </details>
            )}
            <small>
              Applying a workflow replaces the fields in this form. All tool grants reset and the
              budget starts at $0.
            </small>
            <div className="actions">
              <button type="button" disabled={!t || busy} onClick={() => choose(t!, template)}>
                <CalendarDays />
                Use workflow
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  if (await save('template', name, null)) set('')
                }}
              >
                Remove workflow
              </button>
            </div>
          </>
        )}
        <ErrorBox error={error} />
      </div>
    </details>
  )
}
