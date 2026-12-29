import { useState, useEffect } from 'react'
import { Plus, ChevronRight, Search, ArrowRight, ShieldCheck } from 'lucide-react'
import {
  useCenter,
  Task,
  Pack,
  RequiredTest,
  testDescription,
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
  roleNames,
  statusLabel,
  recordName,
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
import {
  Plan,
  Template,
  PlanEditor,
  PlanBadge,
  plans,
  SavedViews,
  WorkflowPicker,
} from './Planning'
import './tasks.css'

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
        <Field name={roleNames[r]} key={r}>
          <input name={r} defaultValue={routes[r]} required />
        </Field>
      ))}
    </div>
  )
}
export const readRoutes = (d: FormData) =>
  Object.fromEntries(roles.map((r) => [r, value(d, r)])) as Routes

const testOptions: Record<string, [string, string, string]> = {
  contains: ['Contains text', 'Exact text', 'Next steps'],
  max_words: ['Word limit', 'Maximum words', '250'],
  heading: ['Starts with a heading', 'Heading without #', 'Launch plan'],
  quote: ['Unique quote', 'Exact words to quote', 'A quiet launch'],
  json_field: ['Has a JSON field', 'Field name', 'title'],
}

// Keep tests with their text when lines move. Require review when an edit
// makes duplicate labels ambiguous.
function requirements(labels: string[], snapshot?: number, index = 0) {
  const counts = new Map<string, number>()
  for (const label of labels) counts.set(label, (counts.get(label) || 0) + 1)
  const seen = new Map<string, number>()
  return labels.map((label, i) => {
    const occurrence = (seen.get(label) || 0) + 1
    seen.set(label, occurrence)
    return {
      label,
      title: (snapshot !== undefined ? 'Skill ' + (index + 1) : 'Task') + ' requirement ' + (i + 1),
      criterion: (snapshot !== undefined ? 'skill.' + (index + 1) + '.' : 'task.') + (i + 1),
      id: JSON.stringify([snapshot, label, counts.get(label), occurrence]),
    }
  })
}
type TestChoice = Omit<RequiredTest, 'criterion'>
function TestSetup({
  row,
  choice,
  change,
}: {
  row: ReturnType<typeof requirements>[number]
  choice?: TestChoice
  change: (next?: TestChoice) => void
}) {
  const { criterion, title, label } = row
  const method = choice?.method || ''
  const numeric = method === 'max_words'
  const countError =
    numeric && choice?.expected
      ? !/^[1-9][0-9]*$/.test(choice.expected)
        ? 'Enter at least 1, without leading zeros.'
        : choice.expected.length > 20 || BigInt(choice.expected) > 2n ** 64n - 1n
          ? 'That word limit is too large. Choose a smaller number.'
          : ''
      : ''
  return (
    <div className="testSetup" role="group" aria-label={title + ' · ' + label}>
      <div className="testChoice">
        <div>
          <small>{title}</small>
          <strong>{label}</strong>
        </div>
        <select
          aria-label={'Test for ' + title.toLowerCase()}
          name={'method-' + criterion}
          value={method}
          onChange={(e) => {
            const next = e.target.value
            const sameKind = (next === 'quote') === (method === 'quote')
            const target = choice && sameKind ? choice.target : next === 'quote' ? 'notes' : 'draft'
            change(next ? { method: next, target, expected: '' } : undefined)
          }}
        >
          <option value="">No fixed test</option>
          {Object.entries(testOptions).map(([id, [name]]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </div>
      {choice && (
        <>
          <div className="two">
            <Field name={method === 'quote' ? 'Source name' : 'Draft name'}>
              <input
                required
                name={'key-' + criterion}
                value={choice.target}
                maxLength={64}
                pattern="([A-Za-z0-9_]|-)+"
                title="Use letters, numbers, underscores or hyphens."
                onChange={(e) => change({ ...choice, target: e.target.value })}
              />
            </Field>
            <Field name={testOptions[method][1]}>
              <input
                required
                ref={(input) => input?.setCustomValidity(countError)}
                name={'expected-' + criterion}
                value={choice.expected}
                placeholder={testOptions[method][2]}
                inputMode={numeric ? 'numeric' : 'text'}
                pattern={numeric ? '[1-9][0-9]{0,19}' : '.*\\S.*'}
                title={numeric ? 'Enter at least 1, without leading zeros.' : 'Enter text.'}
                onChange={(e) => change({ ...choice, expected: e.target.value })}
              />
            </Field>
          </div>
          <p className="testPreview" aria-live="polite">
            {countError ||
              (choice.target && choice.expected.trim()
                ? testDescription({ ...choice, criterion })
                : 'Complete both fields to preview the test.')}
          </p>
        </>
      )}
    </div>
  )
}

// Snapshot identity includes the contents, since a name or a version label can be reused.
export function signature(pack: Pack) {
  return JSON.stringify(pack, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]]),
        )
      : value,
  )
}
type FromWorkflow = { source: Task; template: Template }
function taskRequirements(acceptance: string[], packs: Pack[], selected: number[]) {
  return [
    ...requirements(acceptance),
    ...packs.flatMap((p, i) => requirements(p.tests, selected[i], i)),
  ]
}
function initialChoices(source: Task | undefined, selected: number[]) {
  const choices: Record<string, TestChoice> = {}
  if (source) {
    const rows = taskRequirements(source.spec.acceptance, source.skills, selected)
    for (const { criterion, ...rule } of source.spec.required_tests?.tests || []) {
      const r = rows.find((row) => row.criterion === criterion)
      if (r) choices[r.id] = rule
    }
  }
  return choices
}

export function Create({ pack }: { pack?: Pack }) {
  const [draft, useDraft] = useState<FromWorkflow>()
  return (
    <Overlay name="New task" wide>
      <Intake
        pack={pack}
        key={draft ? JSON.stringify(draft.template) : 'new'}
        draft={draft}
        apply={useDraft}
      />
    </Overlay>
  )
}

function Intake({
  pack,
  draft,
  apply,
}: {
  pack?: Pack
  draft?: FromWorkflow
  apply: (next: FromWorkflow) => void
}) {
  const { data, commit, skillName, refresh, notice, go } = useCenter()
  // Hold this list stable during editing, even if defaults or task order change.
  const [options] = useState(() => {
    const found = new Map<string, { pack: Pack; source: string }>()
    function add(p: Pack, source: string) {
      const key = signature(p)
      if (!found.has(key)) found.set(key, { pack: p, source })
    }
    data.packs.forEach((p) => add(p, 'Saved skill'))
    for (const t of [...data.tasks].sort((a, b) => a.spec.id.localeCompare(b.spec.id)))
      t.skills.forEach((p) => add(p, 'Task ' + t.spec.id))
    data.skillsHistory.forEach((p, i) => add(p, 'Archived copy ' + (i + 1)))
    if (pack) add(pack, 'Selected skill')
    if (!found.size) add(fallback, 'Starter skill')
    return [...found.values()].sort((a, b) => a.pack.name.localeCompare(b.pack.name))
  })
  const source = draft?.source
  const [selected, select] = useState(() => {
    const numbers = new Map(options.map(({ pack }, i) => [signature(pack), i]))
    return (source?.skills || [pack || options[0].pack]).map((p) => numbers.get(signature(p))!)
  })
  const packs = selected.map((j) => options[j].pack)
  const tools = Array.from(new Set(packs.flatMap((p) => p.tools)))
  const [goal, setGoal] = useState(''),
    [id, setId] = useState<string | null>(null)
  const [text, setText] = useState(source?.spec.acceptance.join('\n') || '')
  const [choices, setChoices] = useState<Record<string, TestChoice>>(() =>
    initialChoices(source, selected),
  )
  const acceptance = lines(text)
  const rows = taskRequirements(acceptance, packs, selected)
  const tests = rows.flatMap(({ id, criterion }) => {
    const choice = choices[id]
    return choice ? [{ ...choice, criterion }] : []
  })
  const unused = Object.keys(choices).length - tests.length
  return (
    <Form
      button="Create task"
      disabled={unused > 0}
      submit={async (d) => {
        if (!acceptance.length) throw Error('Add at least one task requirement.')
        const allowed = Object.fromEntries(
          tools.map((tool, i) => [tool, d.getAll('tool' + i)]).filter(([, g]) => g.length),
        )
        const spec = {
          id: value(d, 'id'),
          goal: goal.trim(),
          constraints: lines(value(d, 'constraints')),
          allowed_tools: allowed,
          approval_gates: d.getAll('gate'),
          acceptance,
          ...(tests.length > 0 && { required_tests: { version: 1, tests } }),
          routes: readRoutes(d),
          budget_cents: cents(value(d, 'budget')),
        }
        const create = { op: 'new', spec, skills: packs }
        if (!draft) return commit(create, 'Task created')
        const { source: _, ...defaults } = draft.template
        const plan: Plan = {
          ...defaults,
          project: value(d, 'project'),
          milestone: value(d, 'milestone'),
          depends: [],
          due: '',
        }
        await api(create)
        let message = 'Task and project plan created'
        try {
          await api({
            op: 'planning',
            kind: 'plan',
            revision: data.planning.revision,
            name: spec.id,
            value: plan,
          })
        } catch {
          message =
            'Task created. The plan could not be confirmed. Open the task to check its plan.'
        }
        notice(message)
        go('Task board')
        await refresh()
      }}
    >
      <WorkflowPicker choose={(source, template) => apply({ source, template })} />
      {draft && (
        <>
          <p className="callout">
            Using rules and skills from {source?.spec.id}. Choose permissions and budget again.
            Subtasks start unchecked and deadlines and dependencies stay with the original task.
          </p>
          <div className="two">
            <Field name="Project">
              <input name="project" maxLength={80} defaultValue={draft.template.project} />
            </Field>
            <Field name="Milestone">
              <input name="milestone" maxLength={80} defaultValue={draft.template.milestone} />
            </Field>
          </div>
          {draft.template.estimate && (
            <small>Estimated cost · {money(draft.template.estimate)}</small>
          )}
          {!!draft.template.steps.length && (
            <details>
              <summary>Planned subtasks ({draft.template.steps.length})</summary>
              {draft.template.steps.map((step, i) => (
                <p key={i}>{step.title}</p>
              ))}
            </details>
          )}
        </>
      )}
      <Field name="Task goal">
        <input
          required
          autoFocus
          placeholder="What needs to get done?"
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
        />
      </Field>
      <div className="two">
        <Field name="Short name" hint="Used in filenames.">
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
      <fieldset className="planStack">
        <legend>Skills</legend>
        {packs.map((p, i) => {
          const alternatives = options.filter(
            (item) => item.pack.name === p.name && item.pack !== p,
          )
          return (
            <div className="packChoice" key={i}>
              <div className="actions">
                <select
                  value={selected[i]}
                  aria-label={'Skill ' + (i + 1)}
                  onChange={(e) =>
                    select(selected.map((v, j) => (i === j ? Number(e.target.value) : v)))
                  }
                >
                  {options.map(({ pack: opt, source }, j) => (
                    <option
                      key={j}
                      value={j}
                      disabled={packs.some((q, k) => k !== i && q.name === opt.name)}
                    >
                      {skillName(opt.name)} ·{' '}
                      {opt.metadata ? 'v' + opt.metadata.version : 'Original'} · {source}
                    </option>
                  ))}
                </select>
                {packs.length > 1 && (
                  <button
                    type="button"
                    aria-label={'Remove skill ' + (i + 1)}
                    onClick={() => select(selected.filter((_, j) => j !== i))}
                  >
                    Remove
                  </button>
                )}
              </div>
              <small>{p.purpose}</small>
              <small>
                {money(p.cost_estimate_cents)} minimum
                {p.metadata && ' · ' + money(p.metadata.max_cost_cents) + ' maximum'} ·{' '}
                {p.tools.join(', ')} · {p.permissions.join(', ')}
              </small>
              {!!alternatives.length && (
                <details className="skillComparison">
                  <summary>
                    Compare {alternatives.length} other version
                    {alternatives.length === 1 ? '' : 's'}
                  </summary>
                  {alternatives.map(({ pack: other, source: otherSource }, k) => {
                    const minus = other.permissions.filter((a) => !p.permissions.includes(a))
                    const plus = p.permissions.filter((a) => !other.permissions.includes(a))
                    return (
                      <div key={k}>
                        <strong>
                          {otherSource} · {other.metadata?.version || 'Original'}
                        </strong>
                        <p>{other.purpose}</p>
                        <p>
                          Tools · {other.tools.join(', ')} · Minimum{' '}
                          {money(other.cost_estimate_cents)}
                        </p>
                        <p>
                          {plus.length || minus.length
                            ? [
                                plus.length && 'Selected version adds ' + plus.join(', '),
                                minus.length && 'removes ' + minus.join(', '),
                              ]
                                .filter(Boolean)
                                .join(' and ')
                            : 'Same permissions'}
                        </p>
                        <p>Tests · {other.tests.join(' · ')}</p>
                      </div>
                    )
                  })}
                </details>
              )}
            </div>
          )
        })}
        {packs.length < 64 && options.some((o) => !packs.some((p) => o.pack.name === p.name)) && (
          <div>
            <button
              type="button"
              onClick={() =>
                select([
                  ...selected,
                  options.findIndex((o) => !packs.some((p) => o.pack.name === p.name)),
                ])
              }
            >
              <Plus />
              Add skill
            </button>
          </div>
        )}
        <small>
          Each name can be used once. Changing skills clears the tool permissions below for review.
        </small>
      </fieldset>
      <Field name="Rules to follow">
        <textarea
          name="constraints"
          defaultValue={source?.spec.constraints.join('\n')}
          placeholder="One per line"
          rows={2}
        />
      </Field>
      <Field name="What counts as done?">
        <textarea
          required
          name="acceptance"
          placeholder="One required check per line"
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </Field>
      <fieldset className="testPlan">
        <legend>Required tests</legend>
        <small>
          Choose a test now to lock it in when you create the task. You can run it in Evidence after
          adding the matching draft or source. Test details appear in local task summaries.
        </small>
        {unused > 0 && (
          <div className="testReset" role="alert">
            A requirement or skill changed. Restore it or remove the tests that no longer match.
            <button
              type="button"
              onClick={() => {
                const keep = rows.filter(({ id }) => choices[id])
                setChoices(Object.fromEntries(keep.map(({ id }) => [id, choices[id]])))
              }}
            >
              Remove unmatched tests ({unused})
            </button>
          </div>
        )}
        {rows.map((row) => (
          <TestSetup
            key={row.id}
            row={row}
            choice={choices[row.id]}
            change={(next) => {
              const updated = { ...choices }
              if (next) updated[row.id] = next
              else delete updated[row.id]
              setChoices(updated)
            }}
          />
        ))}
      </fieldset>
      <fieldset key={selected.join('-')}>
        <legend>Allowed tools and permissions</legend>
        <small>Choose only the permissions this task needs. Everything else stays off.</small>
        {tools.map((tool, i) => (
          <div key={i} className="grant">
            <strong>{tool}</strong>
            <div className="choices">
              {Array.from(
                new Set(packs.filter((p) => p.tools.includes(tool)).flatMap((p) => p.permissions)),
              ).map((perm, j) => (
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
        <summary>Model choices</summary>
        <RoutesFields routes={source?.spec.routes || data.routes} />
      </details>
    </Form>
  )
}

function Budget({ t }: { t: Task }) {
  const cap = BigInt(t.spec.budget_cents),
    spent = BigInt(t.spent),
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
      {BigInt(t.available) < cap - spent - held && <small>Limited by the shared budget</small>}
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
        return isActive(t) && (t.verify.readiness === 'blocked' || !!waiting.length)
      case 'waiting':
        return isActive(t) && !!waiting.length
      case 'due':
        return isActive(t) && !!date
      case 'steps':
        return isActive(t) && !!incomplete
      case 'ready':
        return status(t) === 'Ready to close' && !waiting.length && !incomplete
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
    const { waiting, incomplete } = byId(t.spec.id)
    return status(t) === 'Ready to close' && !waiting.length && !incomplete ? 2 : 0
  }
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
          const cards = tasks.filter((t) => lane(t) === i).sort((a, b) => latest(b) - latest(a))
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
              {cards.map((t) => (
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
                    <Status
                      value={
                        status(t) === 'Ready to close' && lane(t) === 0
                          ? 'Plan unfinished'
                          : status(t)
                      }
                    />
                  </span>
                  <PlanBadge t={t} summary={byId(t.spec.id)} />
                  <Budget t={t} />
                </button>
              ))}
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
        <div className="person">
          <Mark name={t.skills[0].name} />
          {t.skills.map((p) => skillName(p.name)).join(', ')}
        </div>
        <div className="facts">
          {[
            ['Budget', t.spec.budget_cents],
            ['Spent', t.spent],
            ['Held', t.held],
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
          {decisions.map(({ e, t, n }) => (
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
          {rows
            .sort((a, b) => b.since - a.since)
            .map((r) => {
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
    !stale || stale.history.length !== t.history.length || stale.available !== t.available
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
    const { error, released } = settlement(amount, r.ceiling_cents, choice === 'incident', incident)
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
                ? 'Resolve incident'
                : choice === 'incident'
                  ? 'Report overrun'
                  : 'Settle reservation'
          }
          danger={choice === 'reject'}
          disabled={
            changed ||
            t.version === 1 ||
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
                    {money(-released)} over the approved amount. The hold stays in place and new
                    paid requests pause until this is resolved.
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
