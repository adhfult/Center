import './library.css'
import { useEffect, useRef, useState } from 'react'
import { Download, Settings2, Search, ArrowUpRight, ArrowRight } from 'lucide-react'
import { zipSync, strToU8 } from 'fflate'
import {
  useCenter,
  useTaskDetail,
  RequiredTest,
  testDescription,
  Check,
  Action,
  Task,
  Pack,
  Overlay,
  Form,
  Field,
  lines,
  value,
  perms,
  roles,
  roleNames,
  recordName,
  title,
  label,
  Mark,
  Status,
  api,
  catalog,
  money,
  cents,
  dollars,
  date,
  kind,
  describe,
  Ready,
  eventBody,
  receipts,
  Empty,
  ErrorBox,
  TaskSelect,
} from './core'
import { RoutesFields, readRoutes, signature } from './tasks'

type Revision = {
  pack: Pack
  identity: string
  saved: boolean
  archived: boolean
  tasks: string[]
}
function versionName(r: Revision) {
  const version = r.pack.metadata ? 'v' + r.pack.metadata.version : 'Unversioned'
  return (
    version + ' · ' + (r.saved ? 'Saved template' : r.archived ? 'Archived' : 'Task ' + r.tasks[0])
  )
}
function SkillVersions({ revisions }: { revisions: Revision[] }) {
  const { open, skillName, commit, refresh } = useCenter()
  const [selected, select] = useState('')
  const [consent, confirm] = useState('')
  const [saving, busy] = useState(false)
  const [error, fail] = useState('')
  const chosen = revisions.find((r) => r.identity === selected) ?? revisions[0]
  const current = revisions[0]
  const p = chosen.pack
  const changed = chosen !== current
  const before = current.pack
  const pair = JSON.stringify([current.identity, chosen.identity])
  const permissions = [
    ...p.permissions.filter((k) => !before.permissions.includes(k)).map((k) => 'Adds ' + label(k)),
    ...before.permissions
      .filter((k) => !p.permissions.includes(k))
      .map((k) => 'Removes ' + label(k)),
  ]
  const maximum = (pack: Pack) => (pack.metadata ? money(pack.metadata.max_cost_cents) : 'No limit')
  async function restore() {
    if (saving || consent !== pair) return
    busy(true)
    fail('')
    try {
      await commit(
        { op: 'savePack', pack: p, expected: current.saved ? before : null },
        'Template saved for future tasks',
      )
      select('')
    } catch (e) {
      fail((e as Error).message)
      await refresh()
    } finally {
      confirm('')
      busy(false)
    }
  }
  return (
    <article className="panel pack">
      <div className="person">
        <Mark name={p.name} size={41} />
        <div>
          <h3>{skillName(p.name)}</h3>
          <small>{versionName(chosen)}</small>
        </div>
      </div>
      {revisions.length > 1 && (
        <Field name={'Versions · ' + revisions.length}>
          <select
            disabled={saving}
            value={revisions.indexOf(chosen)}
            onChange={(e) => {
              select(revisions[Number(e.target.value)].identity)
              confirm('')
              fail('')
            }}
          >
            {revisions.map((r, i) => (
              <option key={r.identity} value={i}>
                {i + 1}. {versionName(r)}
              </option>
            ))}
          </select>
        </Field>
      )}
      <p>{p.purpose}</p>
      <div className="choices">
        {p.permissions.map((k, i) => (
          <span key={i} className="tag">
            {label(k)}
          </span>
        ))}
      </div>
      <small>
        {money(p.cost_estimate_cents)} estimated per request
        {p.metadata ? ' · Maximum ' + money(p.metadata.max_cost_cents) : ' · No skill limit'}
      </small>
      <details>
        <summary>
          Tools and checks · {chosen.tasks.length} {chosen.tasks.length === 1 ? 'task' : 'tasks'}
        </summary>
        <div className="skill-diff">
          <p>Tools · {p.tools.join(', ')}</p>
          <p>Inputs · {p.inputs.join(', ')}</p>
          <p>Tests · {p.tests.join(', ')}</p>
          {p.outputs.map((output, i) => (
            <p key={i}>
              {output} →{' '}
              {p.metadata?.output_checks
                .filter((link) => link.output === output)
                .map((link) => link.test)
                .join(', ') || 'No linked test'}
            </p>
          ))}
          {!!chosen.tasks.length && <p>Used in · {chosen.tasks.join(', ')}</p>}
        </div>
      </details>
      {changed && (
        <div className="skill-diff" aria-live="polite">
          <strong>Compared with {versionName(current)}</strong>
          <p>{permissions.join(' · ') || 'Same permissions'}</p>
          <p>
            Limit · {maximum(before)} → {maximum(p)}
          </p>
          {(['tools', 'tests', 'outputs', 'inputs'] as const).map(
            (field) =>
              JSON.stringify(p[field]) !== JSON.stringify(before[field]) && (
                <p key={field}>
                  {title(field)} · {before[field].join(', ')} → {p[field].join(', ')}
                </p>
              ),
          )}
          {consent === pair ? (
            <>
              <p>
                {current.saved
                  ? 'Your current template will be archived.'
                  : 'This version will become the saved template.'}{' '}
                Existing tasks keep their original settings.
              </p>
              <button disabled={saving} onClick={restore}>
                {saving ? 'Saving…' : 'Confirm restore'}
              </button>
              <button disabled={saving} onClick={() => confirm('')}>
                Cancel
              </button>
            </>
          ) : (
            <button onClick={() => confirm(pair)}>Restore version</button>
          )}
          <ErrorBox error={error} />
        </div>
      )}
      <div className="between">
        {!changed && (
          <button className="link" onClick={() => open({ kind: 'pack', pack: p })}>
            Edit skill
          </button>
        )}
        <button onClick={() => open({ kind: 'create', pack: p })}>
          Use skill <ArrowRight />
        </button>
      </div>
    </article>
  )
}

export function Skills() {
  const { open, data } = useCenter()
  const [search, setSearch] = useState('')
  // A version label can recur. Fold only identical content.
  const groups = new Map<string, Map<string, Revision>>()
  function add(pack: Pack, source: 'saved' | 'archive' | 'task', task?: string) {
    const versions = groups.get(pack.name) || new Map<string, Revision>()
    const identity = signature(pack)
    const r: Revision = versions.get(identity) ?? {
      pack,
      identity,
      saved: false,
      archived: false,
      tasks: [],
    }
    if (source === 'saved') r.saved = true
    if (source === 'archive') r.archived = true
    if (task) r.tasks.push(task)
    versions.set(identity, r)
    groups.set(pack.name, versions)
  }
  for (const p of data.packs) add(p, 'saved')
  for (const t of [...data.tasks].sort((a, b) => a.spec.id.localeCompare(b.spec.id)))
    for (const p of t.skills) add(p, 'task', t.spec.id)
  for (const p of data.skillsHistory) add(p, 'archive')
  const packs = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
  const visible = packs.filter(([, versions]) =>
    [...versions.values()].some(({ pack: p }) =>
      [p.name, title(p.name), p.purpose, ...p.tools, ...p.permissions, ...p.tests].some((text) =>
        text.toLowerCase().includes(search.trim().toLowerCase()),
      ),
    ),
  )
  return (
    <>
      <section className="panel">
        <div className="panelHead">
          <h2>Models for new tasks</h2>
          <button className="link" onClick={() => open({ kind: 'routes' })}>
            <Settings2 /> Configure
          </button>
        </div>
        <div className="routes">
          {roles.map((role) => (
            <div key={role}>
              <small>{roleNames[role]}</small>
              <strong>{data.routes[role]}</strong>
            </div>
          ))}
        </div>
      </section>
      <div className="toolbar">
        <h2>
          Skills <span className="counter">{visible.length}</span>
        </h2>
        <div className="searchfield">
          <Search />
          <input
            type="search"
            aria-label="Find a skill"
            placeholder="Search skills, tools or tests"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>
      {packs.length > 0 && !visible.length && (
        <Empty
          heading="No matching skills"
          detail="Try a different name, tool or test."
          action="Clear search"
          onClick={() => setSearch('')}
        />
      )}
      <div className="packs">
        {visible.map(([name, versions]) => (
          <SkillVersions key={name} revisions={[...versions.values()]} />
        ))}
      </div>
      {!packs.length && (
        <Empty
          heading="Create your first skill"
          detail="Define tools, permissions and checks for future tasks."
          action="New skill"
          onClick={() => open({ kind: 'pack' })}
        />
      )}
      <p className="muted">
        Existing tasks keep their original settings. Saving model names here sets defaults for
        future tasks. It sends no data to a model.
      </p>
    </>
  )
}
export function PackEditor({ p }: { p?: Pack }) {
  const { commit, data, refresh } = useCenter()
  // Freeze the original value for this editor, even if a refresh finishes after opening.
  const [original] = useState(() => data.packs.find((item) => item.name === p?.name) ?? null)
  const [name, set] = useState(p?.name || '')
  const [changes, setChanges] = useState<string[]>([])
  const [outputs, setOutputs] = useState(p?.outputs || [])
  const [tests, setTests] = useState(p?.tests || [])
  const [limited, setLimited] = useState(!p || !!p.metadata)
  const [mapping, setMapping] = useState(() => {
    const initial = new Map<string, string[]>()
    for (const link of p?.metadata?.output_checks || [])
      initial.set(link.output, [...(initial.get(link.output) || []), link.test])
    return initial
  })
  const targets = [...new Set(outputs)]
  const methods = [...new Set(tests)]
  function mapped(output: string) {
    const explicit = mapping.get(output)
    if (explicit) return explicit.filter((test) => methods.includes(test))
    return !p && targets.length === 1 && methods.length === 1 ? methods : []
  }
  function bind(output: string, next: string[]) {
    setMapping((old) => new Map(old).set(output, next))
  }
  const unlinked = limited && targets.some((output) => !mapped(output).length)
  const pairs = targets.flatMap((output) => mapped(output).map((test) => ({ output, test })))
  const previous = p?.metadata?.output_checks || []
  const sameMapping =
    pairs.length === previous.length &&
    previous.every((a) => pairs.some((b) => a.output === b.output && a.test === b.test))
  const editing = name.trim() === p?.name
  const latest = data.packs.find((item) => item.name === p?.name)
  const changedElsewhere = editing && latest && JSON.stringify(latest) !== JSON.stringify(original)
  const duplicate = !editing && catalog(data).some((item) => item.name === name.trim())
  function updateChanges(d: FormData) {
    if (!p) return
    const difference: string[] = []
    function compare(field: string, before: string, after: string) {
      if (before !== after)
        difference.push(field + ' · ' + (before || 'None') + ' → ' + (after || 'None'))
    }
    compare(
      'Permissions',
      [...p.permissions].sort().join(', '),
      d.getAll('permissions').sort().join(', '),
    )
    for (const field of ['tools', 'tests', 'inputs', 'outputs'] as const)
      compare(title(field), p[field].join(', '), lines(value(d, field)).join(', '))
    compare('Estimated cost ($)', dollars(p.cost_estimate_cents), value(d, 'estimate'))
    compare(
      'Maximum cost ($)',
      p.metadata ? dollars(p.metadata.max_cost_cents) : '',
      value(d, 'max'),
    )
    setChanges(difference)
  }
  return (
    <Overlay wide name={p ? 'Edit skill' : 'New skill'}>
      <Form
        button="Save skill"
        disabled={duplicate || !!changedElsewhere || unlinked}
        submit={async (d) => {
          const tools = lines(value(d, 'tools')),
            tests = lines(value(d, 'tests')),
            outputs = lines(value(d, 'outputs')),
            max = value(d, 'max')
          if (
            max &&
            (unlinked ||
              outputs.some(
                (output) =>
                  !pairs.some((link) => link.output === output && tests.includes(link.test)),
              ))
          )
            throw Error('Choose a test for every output.')
          if (!d.getAll('permissions').length || !tests.length || !tools.length)
            throw Error('Select a permission and specify a tool and a test.')
          if (new Set(tools).size !== tools.length) throw Error('Use each tool name only once.')
          if ((!p || p.metadata) && !max)
            throw Error('Enter a maximum for this skill, including zero for free requests.')
          const metadata = max
            ? {
                version: value(d, 'version'),
                max_cost_cents: cents(max),
                audience: p?.metadata?.audience || 'Workspace owner',
                source_note: p?.metadata?.source_note || 'Local skill library',
                input_types: p?.metadata?.input_types || ['text/plain'],
                output_checks: sameMapping ? previous : pairs,
              }
            : undefined
          const pack = {
            name: name.trim(),
            purpose: value(d, 'purpose'),
            tools,
            permissions: d.getAll('permissions'),
            inputs: lines(value(d, 'inputs')),
            outputs,
            tests,
            cost_estimate_cents: cents(value(d, 'estimate')),
            metadata,
          }
          try {
            await commit(
              { op: 'savePack', pack, expected: editing ? original : null },
              'Skill saved',
            )
          } catch (error) {
            await refresh()
            throw error
          }
        }}
      >
        <div
          className="stack"
          onChange={(e) => updateChanges(new FormData(e.currentTarget.closest('form')!))}
        >
          <div className="two">
            <Field name="Short name" hint="Use letters, numbers, hyphens or underscores.">
              <input
                required
                pattern="([A-Za-z0-9_]|-)+"
                maxLength={64}
                value={name}
                onChange={(e) => set(e.target.value)}
                placeholder="code-review"
              />
            </Field>
            <Field name="Version">
              <input name="version" required defaultValue={p?.metadata?.version || '1.0'} />
            </Field>
          </div>
          {duplicate && (
            <ErrorBox error="That name is already in use. Choose another name for your copy." />
          )}
          <Field name="Purpose">
            <input name="purpose" required defaultValue={p?.purpose} />
          </Field>
          <div className="two">
            {(['inputs', 'outputs', 'tools', 'tests'] as const).map((k) => (
              <Field key={k} name={title(k)}>
                <textarea
                  name={k}
                  required
                  rows={2}
                  placeholder="One per line"
                  defaultValue={p?.[k].join('\n')}
                  onChange={(e) => {
                    if (k === 'outputs') setOutputs(lines(e.target.value))
                    if (k === 'tests') setTests(lines(e.target.value))
                  }}
                />
              </Field>
            ))}
          </div>
          <fieldset>
            <legend>Requested permissions</legend>
            <div className="choices">
              {perms.map((k) => (
                <label key={k}>
                  <input
                    name="permissions"
                    type="checkbox"
                    value={k}
                    defaultChecked={p?.permissions.includes(k)}
                  />
                  {title(k)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="two">
            <Field name="Estimate ($)">
              <input
                inputMode="decimal"
                name="estimate"
                required
                defaultValue={dollars(p?.cost_estimate_cents)}
              />
            </Field>
            <Field name="Per-request limit ($)">
              <input
                inputMode="decimal"
                name="max"
                onChange={(e) => setLimited(!!e.target.value.trim())}
                required={!p || !!p.metadata}
                placeholder={p && !p.metadata ? 'No skill limit' : 'Enter a maximum'}
                defaultValue={p?.metadata ? dollars(p.metadata.max_cost_cents) : ''}
              />
            </Field>
          </div>
          <small>
            The estimate helps with planning. A limit blocks requests above it.
            {p &&
              !p.metadata &&
              ' Leave the limit blank to keep this skill without a limit or version.'}
          </small>
          {limited && targets.length > 0 && (
            <fieldset className="stack">
              <legend>Checks for each output</legend>
              <small>
                Choose what reviewers should look for. Set an enforced test when you create a task.
              </small>
              {targets.map((output, i) => {
                const selected = mapped(output)
                return (
                  <div key={output} className="skill-diff">
                    <Field name={output}>
                      <select
                        name={'output-check-' + i}
                        required
                        value={selected[0] || ''}
                        onChange={(e) =>
                          bind(output, [
                            e.target.value,
                            ...selected.slice(1).filter((v) => v !== e.target.value),
                          ])
                        }
                      >
                        <option value="" disabled>
                          Choose a test
                        </option>
                        {methods.map((test) => (
                          <option key={test} value={test}>
                            {test}
                          </option>
                        ))}
                      </select>
                    </Field>
                    {methods.length > 1 && selected.length > 0 && (
                      <details open={selected.length > 1}>
                        <summary>Additional tests · {selected.length - 1}</summary>
                        <div className="choices">
                          {methods
                            .filter((test) => test !== selected[0])
                            .map((test) => (
                              <label key={test}>
                                <input
                                  type="checkbox"
                                  checked={selected.includes(test)}
                                  onChange={(e) =>
                                    bind(
                                      output,
                                      e.target.checked
                                        ? [...selected, test]
                                        : selected.filter((v) => v !== test),
                                    )
                                  }
                                />
                                {test}
                              </label>
                            ))}
                        </div>
                      </details>
                    )}
                  </div>
                )
              })}
              {unlinked && (
                <small role="status">Choose at least one test for each output before saving.</small>
              )}
              {p?.metadata && !sameMapping && (
                <small>These links have changed. Review each output before saving.</small>
              )}
            </fieldset>
          )}
          {p && (
            <div className="skill-diff" aria-live="polite">
              <strong>
                {editing && original
                  ? 'Update this template for future tasks'
                  : 'Save a new template'}
              </strong>
              {changes.map((change) => (
                <p key={change}>{change}</p>
              ))}
              <small>Existing tasks keep their original settings.</small>
            </div>
          )}
          {changedElsewhere && (
            <div className="skill-diff">
              <strong>Another window saved a newer version</strong>
              <p>Current permissions · {latest.permissions.join(', ')}</p>
              <p>
                Current maximum ·{' '}
                {latest.metadata ? money(latest.metadata.max_cost_cents) : 'No skill limit'}
              </p>
              <p>Current tests · {latest.tests.join(', ')}</p>
              <small>
                Save your edits under another name, or close and reopen the updated skill.
              </small>
            </div>
          )}
          {p && editing && (
            <button
              type="button"
              onClick={(e) => {
                set(p.name.slice(0, 59) + '-copy')
                e.currentTarget.closest('form')?.querySelector('input')?.focus()
              }}
            >
              Save as copy
            </button>
          )}
        </div>
      </Form>
    </Overlay>
  )
}
export function RouteEditor() {
  const { data, commit, refresh } = useCenter()
  const [expected] = useState(data.routes)
  const [routes, setRoutes] = useState(expected)
  return (
    <Overlay name="Models for new tasks">
      <Form
        button="Save model choices"
        disabled={roles.some((role) => expected[role] !== data.routes[role])}
        submit={async (d) => {
          try {
            await commit({ op: 'routes', routes: readRoutes(d), expected }, 'Default models saved')
          } catch (error) {
            await refresh()
            throw error
          }
        }}
      >
        <p>Choose labels for future tasks. No model is contacted.</p>
        <div
          onChange={(e) => setRoutes(readRoutes(new FormData(e.currentTarget.closest('form')!)))}
        >
          <RoutesFields routes={expected} />
        </div>
        {roles
          .filter((role) => data.routes[role] !== expected[role])
          .map((role) => (
            <p key={role}>
              Updated in another window · {roleNames[role]} · {data.routes[role]}
            </p>
          ))}
        {roles
          .filter((role) => routes[role] !== expected[role])
          .map((role) => (
            <small key={role}>
              {roleNames[role]} · {expected[role]} → {routes[role]}
            </small>
          ))}
      </Form>
    </Overlay>
  )
}

const methodNames: Record<string, string> = {
  quote: 'Exact quote',
  max_words: 'Maximum words',
  contains: 'Contains text',
  heading: 'Starts with heading',
  json_field: 'JSON field',
  reported: 'Manual report',
}

function record(t: Task, id: string) {
  const a = t.history[Number(id) - 1]?.action
  return a?.op === 'record' ? a : undefined
}

function observationMap(t: Task) {
  return new Map(t.verify.observations.map((s) => s.split(' ') as [string, string]))
}

// Use the latest matching revision. A different file or a different source
// cannot stand in for the record the operator intended to recheck.
function currentTarget(t: Task, target: string) {
  const original = record(t, target)
  if (!original) return ''
  const observations = observationMap(t)
  const source = original.kind === 'proof_quote' ? record(t, original.args[0]) : undefined
  const match = t.history.findLastIndex(({ action }, i) => {
    if (action.op !== 'record' || action.kind !== original.kind) return false
    const state = observations.get('#' + (i + 1))
    if (original.kind === 'proof_artifact')
      return state === 'current' && action.args[0] === original.args[0]
    if (!source || !state || ['stale_source', 'corrected'].includes(state)) return false
    return (
      record(t, action.args[0])?.args[0] === source.args[0] &&
      action.args[1] === original.args[1] &&
      action.args[3] === original.args[3] &&
      action.args[4] === original.args[4]
    )
  })
  return match >= 0 ? String(match + 1) : ''
}

function criterionName(t: Task, id: string) {
  const parts = id.split('.')
  return parts[0] === 'task'
    ? 'Task requirement ' + parts[1]
    : title(t.skills[Number(parts[1]) - 1]?.name || 'Skill') + ' check ' + parts[2]
}
const fieldNames: Record<string, string> = {
  'Target event': 'What should we check?',
  'Source event': 'Source',
  'Earlier event': 'Record to withdraw',
  'Artifact ID': 'Draft name',
  'Artifact text': 'Draft text',
  'Supporting events': 'Supporting records',
  Locator: 'Where in the source?',
  Criterion: 'Requirement',
  Expected: 'Expected result',
  'Source ID': 'Short name',
  'Waiver reason': 'Reason for the exception',
}
const problemFields: Record<string, string[]> = {
  flag: ['Criterion', 'Target event', 'Reported by', 'Problem', 'Linked failure'],
  resolve_flag: ['Problem record', 'Reviewed by', 'Resolution'],
}
function EvidenceFields({ a, t }: { a: Action; t: Task }) {
  if (a.op !== 'record') return <p>{describe(a)}</p>
  const fields = proofFields[kind(a)] ?? problemFields[kind(a)] ?? []
  return (
    <dl className="proof-fields">
      {a.args.map((v, i) => {
        const field =
          fields[i] ??
          (a.kind === 'proof_quote'
            ? i === 3
              ? 'Before'
              : 'After'
            : a.kind === 'proof_check'
              ? 'Summary'
              : 'Supporting event')
        return (
          <div key={i}>
            <dt>{field === 'Target event' ? 'Evidence' : fieldNames[field] || field}</dt>
            <dd>
              {field === 'Method'
                ? methodNames[v] || v
                : field === 'Criterion'
                  ? criterionName(t, v)
                  : field === 'Expected' && a.args[2] === 'quote'
                    ? 'One match'
                    : field === 'Target event' || field === 'Source event'
                      ? 'Record #' + v
                      : v}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

// Resolve the next step from the native projection. A matching quote on an
// older capture, or one disambiguated by extra context, cannot prove this rule.
function testStep(t: Task, rule: RequiredTest, observations: Map<string, string>) {
  let source = ''
  const targets: string[] = []
  for (const [i, { action }] of t.history.entries()) {
    if (action.op !== 'record') continue
    const id = String(i + 1)
    const state = observations.get('#' + id)
    const args = action.args
    if (rule.method !== 'quote') {
      if (action.kind === 'proof_artifact' && state === 'current' && args[0] === rule.target)
        targets.push(id)
    } else if (action.kind === 'proof_source' && state === 'current' && args[0] === rule.target) {
      source = id
    } else if (
      action.kind === 'proof_quote' &&
      args.length === 3 &&
      args[0] === source &&
      args[1] === rule.expected &&
      state &&
      !['stale_source', 'corrected'].includes(state)
    ) {
      targets.push(id)
    }
  }
  if (targets.length) return { targets, source, type: 'check', label: 'Run test' }
  if (rule.method !== 'quote') return { targets, source, type: 'artifact', label: 'Add draft' }
  return source
    ? { targets, source, type: 'quote', label: 'Add quote' }
    : { targets, source, type: 'source', label: 'Add source' }
}

type Followup = Check & { problem?: 'flag' | 'link' | 'resolve'; issue?: string }

function ProblemForm({ t, check }: { t: Task; check: Followup }) {
  const { commit } = useCenter()
  const [key] = useState(receipts)
  const resolving = check.problem === 'resolve'
  const linking = check.problem === 'link'
  const issue = check.issue && t.history[Number(check.issue) - 1]?.action
  const [criterion, select] = useState(linking ? '' : check.criterion)
  const rule = t.spec.required_tests?.tests.find((r) => r.criterion === criterion)
  const observations = observationMap(t)
  const targets = t.history
    .flatMap(({ action: a }, i) => {
      if (a.op !== 'record') return []
      const id = String(i + 1)
      const state = observations.get('#' + id)
      const suffix = state?.startsWith('stale_')
        ? ' · older revision'
        : state === 'corrected'
          ? ' · withdrawn'
          : ''
      if (
        a.kind === 'proof_artifact' &&
        (!rule || (rule.method !== 'quote' && a.args[0] === rule.target))
      )
        return [{ id, name: a.args[0] + ' · ' + a.args[1] + suffix }]
      if (a.kind !== 'proof_quote') return []
      const source = record(t, a.args[0])?.args[0]
      if (
        rule &&
        (rule.method !== 'quote' ||
          source !== rule.target ||
          a.args.length !== 3 ||
          a.args[1] !== rule.expected)
      )
        return []
      return [{ id, name: 'Quote from ' + source + ' · “' + a.args[1].slice(0, 50) + '”' + suffix }]
    })
    .reverse()
  const selected = !linking && targets.some((v) => v.id === check.target) ? check.target : ''
  return (
    <Overlay
      name={resolving ? 'Resolve problem' : linking ? 'Link reported failure' : 'Flag a problem'}
    >
      <Form
        button={resolving ? 'Record resolution' : linking ? 'Link failure' : 'Flag problem'}
        disabled={!resolving && (!criterion || !targets.length)}
        submit={(d) => {
          const author = value(d, 'reporter')
          const reason = value(d, 'reason')
          const args = resolving
            ? ['resolve_flag', check.issue!, author, reason]
            : [
                'flag',
                criterion,
                value(d, 'revision'),
                author,
                reason,
                ...(linking ? [check.issue!] : []),
              ]
          return commit(
            eventBody(t, 'proof', args, key),
            resolving ? 'Resolution recorded' : 'Problem flagged for review',
          )
        }}
      >
        <strong>{t.spec.goal}</strong>
        {issue && (
          <p className="callout test-rule">
            #{check.issue} · {describe(issue)}
          </p>
        )}
        {linking ? (
          <Field name="Requirement">
            <select required value={criterion} onChange={(e) => select(e.target.value)}>
              <option value="">Choose a requirement</option>
              {t.verify.criteria.map((c) => (
                <option key={c.criterion} value={c.criterion}>
                  {c.label} · {criterionName(t, c.criterion)}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          !resolving && (
            <p>
              {check.label} · {criterionName(t, check.criterion)}
            </p>
          )
        )}
        {!resolving && criterion && (
          <Field
            name="Which revision?"
            hint={
              !targets.length
                ? 'Save a matching draft or quote before linking a problem.'
                : undefined
            }
          >
            <select key={criterion} required name="revision" defaultValue={selected}>
              <option value="">Choose a draft or quote</option>
              {targets.map(({ id, name }) => (
                <option key={id} value={id}>
                  #{id} · {name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field name={resolving ? 'Reviewed by' : 'Reported by'} hint="Use a role or a short name.">
          <input required name="reporter" placeholder="Editor" />
        </Field>
        <Field name={resolving ? 'What resolved the problem?' : 'What needs attention?'}>
          <input required name="reason" />
        </Field>
        <small>
          {resolving
            ? 'This closes only the selected problem. Existing test results stay unchanged.'
            : 'Verification stays blocked until someone records a resolution. Your report stays in the local history.'}
        </small>
      </Form>
    </Overlay>
  )
}

function Problems({ t, jump }: { t: Task; jump: (id: string) => void }) {
  const { open } = useCenter()
  const unresolved = t.verify.objections.filter((o) => !o.resolution)
  if (!unresolved.length) return null
  return (
    <section className="panel criteria">
      <div className="panelHead">
        <h2>Open problems · {unresolved.length}</h2>
      </div>
      <p className="inset">
        Verification is paused. Review each report separately from the test results.
      </p>
      {unresolved.map((o) => {
        const report = t.history[Number(o.event) - 1].action
        const check = t.verify.criteria.find((c) => c.criterion === o.criterion)
        function follow(problem: 'link' | 'resolve') {
          const form: Followup = { ...(check || t.verify.criteria[0]), problem, issue: o.event }
          open({ kind: 'proof', task: t, check: form })
        }
        return (
          <article key={o.event} className="proof-review">
            <strong>
              #{o.event} · {check?.label || 'Unlinked failure'}
            </strong>
            <p>
              {report.op === 'record' ? report.args[2] + ' · ' + report.args[3] : describe(report)}
            </p>
            <div>
              <button className="link" onClick={() => jump(o.event)}>
                Read report
              </button>
              {o.source && (
                <button className="link" onClick={() => jump(o.source)}>
                  Original failure #{o.source}
                </button>
              )}
              {o.target && (
                <button className="link" onClick={() => jump(o.target)}>
                  Revision #{o.target}
                </button>
              )}
            </div>
            {t.version === 2 ? (
              <div>
                {!o.criterion && <button onClick={() => follow('link')}>Link failure</button>}
                <button onClick={() => follow('resolve')}>Resolve problem</button>
              </div>
            ) : (
              <small>Upgrade a copy of this task to record a resolution.</small>
            )}
          </article>
        )
      })}
    </section>
  )
}

function Coverage({ t }: { t: Task }) {
  const checks = t.verify.criteria
  const checked = checks.filter((c) => c.status === 'checked').length
  const open = t.verify.objections.filter((o) => !o.resolution).length
  return (
    <small>
      {checked} of {checks.length} checks passed
      {open > 0 && ' · ' + open + (open === 1 ? ' unresolved problem' : ' unresolved problems')}
    </small>
  )
}

function Criteria({ t, jump }: { t: Task; jump: (id: string) => void }) {
  const { open } = useCenter()
  const observations = observationMap(t)
  return (
    <section className="panel criteria">
      <div className="panelHead">
        <h2>Acceptance checks</h2>
        {t.verify.readiness !== 'verified' && <Status value={t.verify.readiness} />}
      </div>
      <p className="inset">
        <Coverage t={t} />
      </p>
      {t.verify.readiness === 'verified' && <p className="inset good">Selected checks passed</p>}
      {t.verify.criteria.map((c) => {
        const rule = t.spec.required_tests?.tests.find((r) => r.criterion === c.criterion)
        const step = rule && testStep(t, rule, observations)
        return (
          <details
            className="proof-check"
            key={c.criterion}
            open={
              rule
                ? c.status !== 'checked'
                : c.status === 'conflict' || c.status.startsWith('stale_')
            }
          >
            <summary className="checkrow">
              <Ready checked={c.status === 'checked'} />
              <span>
                {c.label}
                <small>
                  {criterionName(t, c.criterion)} ·{' '}
                  {rule ? 'Required test' : +c.event ? 'View evidence' : 'Add a check'}
                </small>
                {rule && <small className="test-rule">{testDescription(rule)}</small>}
              </span>
              <Status value={c.status} />
            </summary>
            <div className="proof-review">
              {[c.event, c.conflict]
                .filter((n) => Number(n) > 0)
                .map((n, index) => {
                  const result = record(t, n)
                  const targetId = result?.args[1]
                  const target = targetId && record(t, targetId)
                  return (
                    <div key={n}>
                      <button className="link" onClick={() => jump(n)}>
                        {index ? 'Conflicting record' : 'Record'} #{n} <ArrowRight />
                      </button>
                      {result?.kind === 'proof_check' && (
                        <p>
                          {methodNames[result.args[2]]} ·{' '}
                          {result.args[2] === 'quote' ? 'One match' : result.args[3]}
                        </p>
                      )}
                      {result?.kind === 'proof_waive' && <p>Reason · {result.args[2]}</p>}
                      {target && (
                        <button className="link" onClick={() => jump(targetId)}>
                          {target.kind === 'proof_quote'
                            ? 'Quote'
                            : target.args[0] + ' · ' + target.args[1]}{' '}
                          #{targetId}
                        </button>
                      )}
                      {target && target.kind === 'proof_quote' && (
                        <button className="link" onClick={() => jump(target.args[0])}>
                          Source #{target.args[0]}
                        </button>
                      )}
                    </div>
                  )
                })}
              {rule && c.status === 'failed' && (
                <p>
                  Use Add evidence to save a revised draft named “{rule.target}”, then run the test
                  again.
                </p>
              )}
              {rule && ['ambiguous_quote', 'missing_quote'].includes(c.status) && (
                <p>
                  Review the source and quote. If the capture was wrong, add a new source named “
                  {rule.target}” and quote it again.
                </p>
              )}
              {step && step.type !== 'check' && (
                <p>
                  {step.type === 'source'
                    ? 'Save the source first, then add the exact quote.'
                    : step.type === 'quote'
                      ? 'Save the quote from the current source before testing.'
                      : 'Save a draft with this name before testing.'}
                </p>
              )}
              {t.version === 2 && (
                <>
                  <button onClick={() => open({ kind: 'proof', task: t, check: c })}>
                    {step?.label || (+c.event ? 'Check again' : 'Add check')}
                  </button>
                  {(c.target ||
                    step?.targets.length ||
                    (!rule &&
                      t.history.some(({ action }) =>
                        ['proof_artifact', 'proof_quote'].includes(action.kind || ''),
                      ))) && (
                    <button
                      className="link"
                      onClick={() => {
                        const form: Followup = { ...c, problem: 'flag' }
                        open({ kind: 'proof', task: t, check: form })
                      }}
                    >
                      Flag a problem
                    </button>
                  )}
                </>
              )}
            </div>
          </details>
        )
      })}
    </section>
  )
}
export function Evidence({ t }: { t: Task }) {
  const { task, error, retry } = useTaskDetail(t)
  const { data, go, refresh } = useCenter()
  return (
    <>
      <div className="toolbar">
        <TaskSelect tasks={data.tasks} />
        <button onClick={() => go('Handoffs', t.spec.id)}>
          Handoff <ArrowUpRight />
        </button>
      </div>
      {error ? (
        <>
          <ErrorBox error={error} />
          <button
            onClick={async () => {
              await refresh()
              retry()
            }}
          >
            Refresh task
          </button>
        </>
      ) : task ? (
        <EvidenceLog key={task.spec.id} t={task} />
      ) : (
        <div className="skeleton" />
      )}
    </>
  )
}
function EvidenceLog({ t }: { t: Task }) {
  const { open } = useCenter()
  function jump(n: string) {
    search('')
    set('')
    requestAnimationFrame(() => {
      const entry = document.getElementById('record-' + n)
      entry?.focus({ preventScroll: true })
      entry?.scrollIntoView({ block: 'center' })
    })
  }
  const [query, search] = useState(''),
    [filter, set] = useState('')
  const entries = t.history
    .map((e, i) => ({ ...e, n: i + 1 }))
    .filter((e) => e.action.op === 'evidence' || e.action.kind?.startsWith('proof_'))
    .reverse()
  const rows = entries.filter(
    (e) =>
      (!filter || kind(e.action) === filter) &&
      (e.action.op === 'record' ? e.action.args.join(' ') : describe(e.action))
        .toLowerCase()
        .includes(query.toLowerCase()),
  )
  const observations = observationMap(t)
  return (
    <div className="evidenceGrid evidence-log">
      <section className="panel">
        <div className="panelHead">
          <h2>Evidence log</h2>
          <select
            aria-label="Filter by type"
            className="compact"
            value={filter}
            onChange={(e) => set(e.target.value)}
          >
            <option value="">All types</option>
            {[...new Set(entries.map((e) => kind(e.action)))].map((k) => (
              <option key={k} value={k}>
                {recordName(k)}
              </option>
            ))}
          </select>
        </div>
        <div className="searchfield inset">
          <Search />
          <input
            aria-label="Find evidence"
            placeholder="Find in this task, including private records…"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        {rows.map((e) => (
          <article key={e.n} className="entry" id={'record-' + e.n} tabIndex={-1}>
            <div className="between">
              <strong>
                #{e.n} · {recordName(kind(e.action))}
              </strong>
              <small>{date(e.unix_seconds)}</small>
            </div>
            <EvidenceFields a={e.action} t={t} />
            {observations.has('#' + e.n) && <Status value={observations.get('#' + e.n)!} />}
          </article>
        ))}
        {!rows.length && (
          <Empty
            heading={entries.length ? 'No matches' : 'No evidence yet'}
            detail={
              entries.length ? 'Try another term or type.' : 'Start with a source or file revision.'
            }
          />
        )}
      </section>
      <div className="stack">
        <Problems t={t} jump={jump} />
        <Criteria t={t} jump={jump} />
        <p className="callout">
          Checks cover only the text and tests you chose. Review the method and the revision before
          you mark the task as shipped.
        </p>
        <button onClick={() => open({ kind: 'task', task: t })}>
          View full history <ArrowRight />
        </button>
      </div>
    </div>
  )
}
const proofFields: Record<string, string[]> = {
  source: ['Source ID', 'Title', 'Origin', 'Visibility', 'Source text'],
  quote: ['Source event', 'Exact quote', 'Locator'],
  artifact: ['Artifact ID', 'Revision', 'Description', 'File reference', 'Artifact text'],
  check: ['Criterion', 'Target event', 'Method', 'Expected'],
  claim: ['Claim', 'Supporting events'],
  decision: [
    'Alternatives',
    'Reason',
    'Uncertainty',
    'What would change this decision',
    'Supporting events',
  ],
  correct: ['Earlier event', 'Correction reason'],
  waive: ['Criterion', 'Target event', 'Waiver reason'],
  file: ['File reference', 'Change description'],
  test_pass: ['Test name', 'Report'],
  test_fail: ['Test name', 'Report'],
}
const methods = ['quote', 'max_words', 'contains', 'heading', 'json_field', 'reported']
export function ProofForm({ t, check }: { t: Task; check?: Followup }) {
  if (check?.problem) return <ProblemForm t={t} check={check} />
  return <EvidenceForm t={t} check={check} />
}
function EvidenceForm({ t, check }: { t: Task; check?: Check }) {
  const { commit } = useCenter(),
    [key] = useState(receipts)
  const previous = check && record(t, check.event)
  const test = previous?.kind === 'proof_check' ? previous.args : undefined
  const [criterion, selectCriterion] = useState(check?.criterion || t.verify.criteria[0].criterion)
  const rule = t.spec.required_tests?.tests.find((r) => r.criterion === criterion)
  const observations = observationMap(t)
  const step = rule && testStep(t, rule, observations)
  const [choice, set] = useState(
    !check ? 'source' : step && step.type !== 'check' ? 'prepare' : 'check',
  )
  const [customMethod, choose] = useState(test?.[2] || 'quote')
  const preparing = choice === 'prepare'
  const type = preparing && step ? step.type : choice
  const bound = type === 'check' || type === 'waive' ? rule : undefined
  const method = bound?.method || customMethod
  const testKey = (t.spec.required_tests ? criterion : '') + method
  const missingTarget = bound && step && !step.targets.length
  const original = check?.criterion === criterion ? check : undefined
  const current = bound ? step?.targets.at(-1) : original && currentTarget(t, original.target)
  const running = !!bound && type === 'check'
  const fixed: Record<string, string> = {}
  if (preparing && rule) {
    fixed['Source ID'] = fixed['Artifact ID'] = rule.target
    fixed['Exact quote'] = rule.expected
  }
  if (bound) {
    fixed.Method = bound.method
    fixed.Expected = bound.method === 'quote' ? 'unique' : bound.expected
  }
  const fields = proofFields[type]
  const prior = t.history
    .map((e, i) => ({ n: String(i + 1), action: e.action }))
    .filter((e) => e.action.kind?.startsWith('proof_'))
  return (
    <Overlay name="Add evidence">
      <Form
        button={running ? 'Run test' : 'Record evidence'}
        disabled={t.version !== 2 || !!missingTarget}
        submit={(d) => {
          const args = fields.flatMap((f) => {
            if (f === 'Supporting events') return lines(value(d, f).replaceAll(',', '\n'))
            if (fixed[f] !== undefined) return [fixed[f]]
            if (
              t.spec.required_tests &&
              ['Source text', 'Exact quote', 'Artifact text'].includes(f)
            )
              return [String(d.get(f) || '')]
            return [value(d, f)]
          })
          if (type === 'check' && method === 'reported') args.push(value(d, 'summary'))
          const legacy = ['file', 'test_pass', 'test_fail'].includes(type)
          return commit(
            eventBody(t, legacy ? 'evidence' : 'proof', [type, ...args], key),
            running
              ? 'Test recorded. Review the result under Acceptance checks.'
              : 'Evidence recorded',
          )
        }}
      >
        <strong>{t.spec.goal}</strong>
        {t.version !== 2 && (
          <ErrorBox error="This older task is read-only. Migrate it before adding evidence." />
        )}
        {original && !bound && type === 'check' && (
          <p className="callout">
            {current
              ? 'Review the test and the current record #' + current + ' before saving.'
              : 'Choose a current record for this check. For a changed source, capture a fresh quote first.'}
          </p>
        )}
        <Field name="Record type">
          <select
            value={type}
            onChange={(e) => {
              set(e.target.value)
              choose('quote')
            }}
          >
            {Object.keys(proofFields).map((k) => (
              <option key={k} value={k}>
                {recordName(k)}
              </option>
            ))}
          </select>
        </Field>
        <div className="stack" key={choice}>
          {fields.map((f) => {
            if (bound && (f === 'Method' || f === 'Expected')) return null
            if (missingTarget && f !== 'Criterion') return null
            let choices: [string, string][] | undefined
            if (f === 'Criterion')
              choices = t.verify.criteria.map((c) => [
                c.criterion,
                c.label + ' · ' + criterionName(t, c.criterion),
              ])
            if (f === 'Visibility')
              choices = [
                ['private', 'Private'],
                ['public', 'Public'],
              ]
            if (f === 'Method') choices = methods.map((m) => [m, methodNames[m]])
            if (f === 'Expected' && method === 'quote') choices = [['unique', 'Unique match']]
            if (f === 'Expected' && method === 'reported')
              choices = [
                ['pass', 'Pass'],
                ['fail', 'Fail'],
              ]
            if (f.endsWith(' event'))
              choices = prior
                .filter((e) => {
                  const k = kind(e.action)
                  if (f === 'Earlier event') return !['correct', 'flag', 'resolve_flag'].includes(k)
                  if (
                    ['stale_artifact', 'stale_source', 'corrected'].includes(
                      observations.get('#' + e.n) || '',
                    )
                  )
                    return false
                  if (f === 'Source event')
                    return k === 'source' && (!preparing || e.n === step?.source)
                  if (bound) return step?.targets.includes(e.n)
                  if (type === 'waive' || method === 'reported')
                    return ['artifact', 'quote'].includes(k)
                  return k === (method === 'quote' ? 'quote' : 'artifact')
                })
                .map((e) => [
                  e.n,
                  '#' +
                    e.n +
                    ' · ' +
                    recordName(kind(e.action)) +
                    ' · ' +
                    describe(e.action).slice(0, 50),
                ])
            return (
              <Field
                name={fieldNames[f] || f}
                key={f}
                hint={
                  f === 'Supporting events'
                    ? 'Enter earlier record numbers, separated by commas.'
                    : choices?.length === 0
                      ? 'Add a compatible record first.'
                      : undefined
                }
              >
                {choices ? (
                  <select
                    name={f}
                    key={f === 'Target event' || f === 'Expected' ? testKey : f}
                    value={f === 'Method' ? method : undefined}
                    defaultValue={
                      f === 'Criterion'
                        ? criterion
                        : f === 'Target event' && (bound || original)
                          ? current || ''
                          : f === 'Expected' && original && method === test?.[2]
                            ? test[3]
                            : undefined
                    }
                    required
                    onChange={(e) => {
                      if (f === 'Method') choose(e.target.value)
                      if (f === 'Criterion') {
                        selectCriterion(e.target.value)
                        if (t.spec.required_tests)
                          choose(
                            e.target.value === check?.criterion ? test?.[2] || 'quote' : 'quote',
                          )
                      }
                    }}
                  >
                    {f === 'Target event' && original && !choices.some(([v]) => v === current) && (
                      <option value="">Choose a record</option>
                    )}
                    {choices.map(([v, k]) => (
                      <option key={v} value={v}>
                        {k}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    name={f}
                    required
                    key={f === 'Expected' ? testKey : f}
                    autoFocus={preparing && ['Title', 'Locator', 'Revision'].includes(f)}
                    readOnly={fixed[f] !== undefined}
                    defaultValue={
                      fixed[f] ??
                      (f === 'Expected' && original && method === test?.[2] ? test[3] : undefined)
                    }
                  />
                )}
              </Field>
            )
          })}
        </div>
        {(preparing || bound) && rule && step && (
          <div className="callout proof-guide">
            <div aria-live="polite">
              <strong>{preparing ? 'Preparing evidence' : 'Required test'}</strong>
              <p className="test-rule">{testDescription(rule)}</p>
              {preparing && (
                <p>
                  {type === 'source'
                    ? 'After saving, choose Add quote under Acceptance checks.'
                    : 'After saving, choose Run test under Acceptance checks.'}
                </p>
              )}
              {missingTarget && <p>Add matching evidence before continuing.</p>}
              {type === 'waive' && <p>An exception leaves this test unverified.</p>}
            </div>
            {missingTarget && (
              <button type="button" onClick={() => set('prepare')}>
                {step.label}
              </button>
            )}
          </div>
        )}
        {type === 'test_fail' && (
          <p className="callout">
            This records an unlinked failure and blocks verification. To name a particular draft or
            quote, use Flag a problem under Acceptance checks.
          </p>
        )}
        {type === 'check' && method === 'reported' && (
          <Field name="Summary">
            <input required name="summary" />
          </Field>
        )}
        <small>
          Evidence remains in plaintext on this device. Use single-line text without credentials or
          personal details. Paths and commands are never executed.
        </small>
      </Form>
    </Overlay>
  )
}
const files = ['SPEC.md', 'EVIDENCE.md', 'ACCEPTANCE.md']
type Packet = { files: Record<string, string> }
export function Handoffs({ t }: { t: Task }) {
  // Never carry an opt-in private profile across task changes.
  return <HandoffPreview key={t.spec.id} t={t} />
}
function HandoffPreview({ t }: { t: Task }) {
  const { data, notice, refresh } = useCenter()
  const [privateMode, priv] = useState(false),
    [tab, select] = useState(files[0]),
    [since, setSince] = useState('0'),
    [checking, setChecking] = useState(false),
    [retry, tryAgain] = useState(0)
  const [packet, show] = useState<(Packet & { tag: string }) | null>(null),
    [error, fail] = useState('')
  const profile = privateMode ? 'private' : 'shareable',
    tag = [t.spec.id, t.history.length, t.available, since, profile, retry].join('/')
  const contents = packet?.tag === tag ? packet.files : null
  const active = useRef('')
  async function readPacket() {
    const packet = await api<Packet>({
      op: 'packet',
      id: t.spec.id,
      profile,
      since: +since,
      revision: t.history.length,
      balance: t.available,
    })
    if (!files.every((file) => typeof packet.files?.[file] === 'string'))
      throw Error('Some handoff files are missing. Refresh the preview before downloading.')
    return packet
  }
  useEffect(() => {
    let live = true
    active.current = tag
    fail('')
    show(null)
    setChecking(false)
    if (!/^\d+$/.test(since) || +since > t.history.length) {
      fail('Choose a record number from 0 to ' + t.history.length + '.')
    } else {
      readPacket()
        .then((v) => {
          if (live) show({ ...v, tag })
        })
        .catch((e) => {
          if (live) fail(e.message)
        })
    }
    return () => {
      live = false
      active.current = ''
    }
  }, [tag])
  async function download() {
    if (!contents || checking) return
    setChecking(true)
    try {
      const fresh = await readPacket()
      if (active.current !== tag) return
      if (!files.every((k) => fresh.files[k] === contents[k]))
        throw Error('The handoff changed. Refresh and review the updated files before downloading.')
      const bytes = zipSync(Object.fromEntries(files.map((k) => [k, strToU8(contents[k])])))
      const url = URL.createObjectURL(
        new Blob([new Uint8Array(bytes)], { type: 'application/zip' }),
      )
      const link = document.createElement('a')
      link.href = url
      link.download =
        (privateMode ? t.spec.id : 'center') + '-' + profile + '-r' + t.history.length + '.zip'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
      notice('Three handoff files downloaded')
    } catch (e) {
      if (active.current === tag) {
        show(null)
        fail((e as Error).message)
      }
    } finally {
      if (active.current === tag) setChecking(false)
    }
  }
  return (
    <>
      <div className="toolbar">
        <TaskSelect tasks={data.tasks} />
        <div className="tabs" aria-label="Handoff privacy">
          {['Shareable', 'Private'].map((s, i) => (
            <button
              key={s}
              aria-pressed={privateMode === !!i}
              className={privateMode === !!i ? 'active' : ''}
              onClick={() => priv(!!i)}
            >
              {s}
            </button>
          ))}
        </div>
      </div>
      <section className="panel packet-controls">
        <div>
          <strong>
            {title(profile)} · Revision {t.history.length} · {money(t.available)} available
          </strong>
          <p>
            {privateMode
              ? 'Includes original text, names, paths and feedback. Keep these files private.'
              : 'Hides source text, paths, task IDs and feedback. Review the amounts and checks before sharing.'}
          </p>
        </div>
        <Field
          name="Changes since record"
          hint="Use 0 for all records. Compare earlier checks in ACCEPTANCE.md."
        >
          <input
            type="number"
            min="0"
            max={t.history.length}
            value={since}
            onChange={(e) => setSince(e.target.value)}
          />
        </Field>
        <button className="primary" disabled={!contents || checking} onClick={download}>
          <Download /> {checking ? 'Checking files…' : 'Download ZIP'}
        </button>
      </section>
      <section className="panel packet">
        <div className="panelHead">
          <strong>Readiness</strong>
          <Status value={t.verify.readiness} />
        </div>
        <p className="inset">
          <Coverage t={t} />
        </p>
        {contents && +since > 0 && (
          <div className="proof-review">
            <strong>
              Changes since #{since} · {t.history.length - +since} new records
            </strong>
            <button className="link" onClick={() => select('ACCEPTANCE.md')}>
              Compare check results <ArrowRight />
            </button>
          </div>
        )}
        <div className="tabs">
          {files.map((f) => (
            <button
              key={f}
              className={f === tab ? 'active' : ''}
              aria-pressed={f === tab}
              onClick={() => select(f)}
            >
              {f}
            </button>
          ))}
        </div>
        {error && (
          <div className="pack">
            <ErrorBox error={error} />
            <button
              onClick={async () => {
                await refresh()
                tryAgain((n) => n + 1)
              }}
            >
              Refresh preview
            </button>
          </div>
        )}
        {contents ? <pre>{contents[tab]}</pre> : !error && <div className="skeleton" />}
      </section>
    </>
  )
}
