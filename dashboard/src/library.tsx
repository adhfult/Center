import './library.css'
import { useEffect, useRef, useState } from 'react'
import { Download, Settings2, Search, ArrowUpRight, ArrowRight } from 'lucide-react'
import { zipSync, strToU8 } from 'fflate'
import {
  useCenter,
  useTaskDetail,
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
import { RoutesFields, readRoutes } from './tasks'

export function Skills() {
  const { open, data, skillName } = useCenter(),
    packs = catalog(data)
  const [search, setSearch] = useState('')
  const visible = packs.filter((p) =>
    [p.name, title(p.name), p.purpose, ...p.tools, ...p.permissions, ...p.tests].some((text) =>
      text.toLowerCase().includes(search.trim().toLowerCase()),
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
        {visible.map((p) => (
          <article className="panel pack" key={p.name}>
            <div className="person">
              <Mark name={p.name} size={41} />
              <div>
                <h3>{skillName(p.name)}</h3>
                <small>
                  {data.packs.some((item) => item.name === p.name)
                    ? 'Saved template'
                    : 'From a task'}
                  {p.metadata && ' · v' + p.metadata.version}
                </small>
              </div>
            </div>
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
            <div className="between">
              <button className="link" onClick={() => open({ kind: 'pack', pack: p })}>
                Edit skill
              </button>
              <button onClick={() => open({ kind: 'create', pack: p })}>
                Use skill <ArrowRight />
              </button>
            </div>
          </article>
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
        Existing tasks keep their original settings. Choosing a model here saves its name for future
        tasks. Center never contacts it.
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
        disabled={duplicate || !!changedElsewhere}
        submit={async (d) => {
          const tools = lines(value(d, 'tools')),
            tests = lines(value(d, 'tests')),
            outputs = lines(value(d, 'outputs')),
            max = value(d, 'max')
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
                output_checks:
                  p?.metadata &&
                  outputs.join('\n') === p.outputs.join('\n') &&
                  tests.join('\n') === p.tests.join('\n')
                    ? p.metadata.output_checks
                    : outputs.map((output, i) => ({
                        output,
                        test: tests[Math.min(i, tests.length - 1)],
                      })),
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
              ' Leave the limit blank to keep this skill without a limit or version.'}{' '}
            New outputs pair with tests in order, repeating the last test if needed.
          </small>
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
function EvidenceFields({ a, t }: { a: Action; t: Task }) {
  if (a.op !== 'record') return <p>{describe(a)}</p>
  const fields = proofFields[kind(a)] ?? []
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
            <dt>{fieldNames[field] || field}</dt>
            <dd>
              {field === 'Method'
                ? methodNames[v] || v
                : field === 'Criterion'
                  ? criterionName(t, v)
                  : v}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

function Criteria({ t, jump }: { t: Task; jump: (id: string) => void }) {
  const { open } = useCenter()
  return (
    <section className="panel criteria">
      <div className="panelHead">
        <h2>Acceptance checks</h2>
        {t.verify.readiness !== 'verified' && <Status value={t.verify.readiness} />}
      </div>
      {t.verify.readiness === 'verified' && <p className="inset good">Selected checks passed</p>}
      {t.verify.criteria.map((c) => (
        <details
          className="proof-check"
          key={c.criterion}
          open={c.status === 'conflict' || c.status.startsWith('stale_')}
        >
          <summary className="checkrow">
            <Ready checked={c.status === 'checked'} />
            <span>
              {c.label}
              <small>
                {criterionName(t, c.criterion)} · {+c.event ? 'View evidence' : 'Add a check'}
              </small>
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
                        {methodNames[result.args[2]]} · {result.args[3]}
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
            {t.version === 2 && (
              <button onClick={() => open({ kind: 'proof', task: t, check: c })}>
                {+c.event ? 'Check again' : 'Add check'}
              </button>
            )}
          </div>
        </details>
      ))}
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
export function ProofForm({ t, check }: { t: Task; check?: Check }) {
  const { commit } = useCenter(),
    [key] = useState(receipts)
  const previous = check && record(t, check.event)
  const test = previous?.kind === 'proof_check' ? previous.args : undefined
  const [type, set] = useState(check ? 'check' : 'source'),
    [method, choose] = useState(test?.[2] || 'quote')
  const current = check && currentTarget(t, check.target)
  const observations = observationMap(t)
  const fields = proofFields[type]
  const prior = t.history
    .map((e, i) => ({ n: String(i + 1), action: e.action }))
    .filter((e) => e.action.kind?.startsWith('proof_'))
  return (
    <Overlay name="Add evidence">
      <Form
        button="Record evidence"
        disabled={t.version !== 2}
        submit={(d) => {
          const args = fields.flatMap((f) =>
            f === 'Supporting events' ? lines(value(d, f).replaceAll(',', '\n')) : [value(d, f)],
          )
          if (type === 'check' && method === 'reported') args.push(value(d, 'summary'))
          const legacy = ['file', 'test_pass', 'test_fail'].includes(type)
          return commit(
            eventBody(t, legacy ? 'evidence' : 'proof', [type, ...args], key),
            'Evidence recorded',
          )
        }}
      >
        <strong>{t.spec.goal}</strong>
        {t.version !== 2 && (
          <ErrorBox error="This older task is read-only. Migrate it before adding evidence." />
        )}
        {check && (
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
        <div className="stack" key={type}>
          {fields.map((f) => {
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
                  if (f === 'Earlier event') return k !== 'correct'
                  if (
                    ['stale_artifact', 'stale_source', 'corrected'].includes(
                      observations.get('#' + e.n) || '',
                    )
                  )
                    return false
                  if (f === 'Source event') return k === 'source'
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
                    key={f === 'Target event' || f === 'Expected' ? method : f}
                    defaultValue={
                      f === 'Criterion'
                        ? check?.criterion
                        : f === 'Method'
                          ? method
                          : f === 'Target event' && check
                            ? current || ''
                            : f === 'Expected' && method === test?.[2]
                              ? test[3]
                              : undefined
                    }
                    required
                    onChange={f === 'Method' ? (e) => choose(e.target.value) : undefined}
                  >
                    {f === 'Target event' && check && !choices.some(([v]) => v === current) && (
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
                    key={f === 'Expected' ? method : f}
                    defaultValue={f === 'Expected' && method === test?.[2] ? test[3] : undefined}
                  />
                )}
              </Field>
            )
          })}
        </div>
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
        <Field name="Changes since record" hint="Use 0 for the full history.">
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
