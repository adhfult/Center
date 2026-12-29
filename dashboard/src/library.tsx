import './library.css'
import { Metrics } from './Operations'
import { useState } from 'react'
import { Settings2, Search, ArrowRight } from 'lucide-react'
import {
  useCenter,
  Pack,
  Overlay,
  Form,
  Field,
  lines,
  value,
  perms,
  roles,
  roleNames,
  title,
  label,
  Mark,
  catalog,
  money,
  cents,
  dollars,
  Empty,
  ErrorBox,
} from './core'
import { RoutesFields, readRoutes, signature } from './Intake'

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
  const { data, open, skillName, commit, refresh } = useCenter()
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
          <Metrics tasks={data.tasks.filter((t) => chosen.tasks.includes(t.spec.id))} />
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
  const { open, data, go } = useCenter()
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
          <button className="link" onClick={() => go('Experiments')}>
            Experiments
          </button>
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
