import { useState } from 'react'
import { Plus } from 'lucide-react'
import {
  useCenter,
  Task,
  Pack,
  RequiredTest,
  testDescription,
  Routes,
  Overlay,
  Form,
  Field,
  lines,
  value,
  roles,
  roleNames,
  label,
  api,
  money,
  cents,
} from './core'
import { Plan, Template, WorkflowPicker } from './Planning'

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
