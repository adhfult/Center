import { useEffect, useState } from 'react'
import { Download, Settings2, Search, ArrowUpRight, ArrowRight } from 'lucide-react'
import { zipSync, strToU8 } from 'fflate'
import {
  useCenter,
  Task,
  Pack,
  Overlay,
  Form,
  Field,
  lines,
  value,
  perms,
  roles,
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
  const { open, data } = useCenter(),
    packs = catalog(data)
  return (
    <>
      <section className="panel">
        <div className="panelHead">
          <h2>Default model routing</h2>
          <button className="link" onClick={() => open({ kind: 'routes' })}>
            <Settings2 /> Configure
          </button>
        </div>
        <div className="routes">
          {roles.map((role) => (
            <div key={role}>
              <small>{title(role)}</small>
              <strong>{data.routes[role]}</strong>
            </div>
          ))}
        </div>
      </section>
      <h2>
        Skill packs <span className="counter">{packs.length}</span>
      </h2>
      <div className="packs">
        {packs.map((p) => (
          <article className="panel pack" key={p.name}>
            <div className="person">
              <Mark name={p.name} size={41} />
              <div>
                <h3>{title(p.name)}</h3>
                <small>
                  {p.metadata ? 'v' + p.metadata.version : 'Original'} · {p.name} · {p.tools.length}{' '}
                  tools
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
            <small>Estimated {money(p.cost_estimate_cents)} per request</small>
            <div className="between">
              <button className="link" onClick={() => open({ kind: 'pack', pack: p })}>
                Edit pack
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
          heading="Create your first skill pack"
          detail="Define tools, permissions and checks for future tasks."
          action="New skill"
          onClick={() => open({ kind: 'pack' })}
        />
      )}
      <p className="muted">
        Changes apply to future tasks. Existing tasks keep their original skill and model snapshots.
        Model names are labels only.
      </p>
    </>
  )
}
export function PackEditor({ p }: { p?: Pack }) {
  const { commit } = useCenter()
  const [name, set] = useState(p?.name || '')
  return (
    <Overlay wide name={p ? 'Edit skill pack' : 'New skill pack'}>
      <Form
        button="Save skill pack"
        submit={(d) => {
          const tools = lines(value(d, 'tools')),
            tests = lines(value(d, 'tests')),
            outputs = lines(value(d, 'outputs')),
            max = value(d, 'max')
          if (!d.getAll('permissions').length || !tests.length || !tools.length)
            throw Error('Select a permission and specify a tool and a test.')
          if (new Set(tools).size !== tools.length) throw Error('Use each tool name only once.')
          const metadata = max
            ? {
                version: value(d, 'version'),
                max_cost_cents: cents(max),
                audience: p?.metadata?.audience || 'Operator',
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
          return commit({ op: 'savePack', pack }, 'Skill pack saved')
        }}
      >
        <div className="two">
          <Field name="Skill ID">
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
              required
              defaultValue={dollars(p?.metadata?.max_cost_cents ?? p?.cost_estimate_cents)}
            />
          </Field>
        </div>
        <small>
          Use a new ID to create a copy. Saving the same ID replaces its template for future tasks only.
          Edited outputs pair with tests in order, repeating the last test if needed.
        </small>
      </Form>
    </Overlay>
  )
}
export function RouteEditor() {
  const { data, commit } = useCenter()
  return (
    <Overlay name="Model routing">
      <Form
        button="Save routes"
        submit={(d) =>
          commit({ op: 'routes', routes: readRoutes(d) }, 'New tasks will use these routes')
        }
      >
        <p>Choose labels for future tasks. No model is contacted.</p>
        <RoutesFields routes={data.routes} />
      </Form>
    </Overlay>
  )
}

function Criteria({ t }: { t: Task }) {
  return (
    <section className="panel criteria">
      <div className="panelHead">
        <h2>Acceptance checks</h2>
        <Status value={t.verify.readiness} />
      </div>
      {t.verify.criteria.map((c) => (
        <div className="checkrow" key={c.criterion}>
          <Ready checked={c.status === 'checked'} />
          <span>
            {c.label}
            <small>
              {c.criterion}
              {+c.event ? ' · #' + c.event + ' on #' + c.target : ''}
            </small>
          </span>
          <Status value={c.status} />
        </div>
      ))}
    </section>
  )
}
export function Evidence({ t }: { t: Task }) {
  const { data, open, go } = useCenter()
  const [query, search] = useState(''),
    [filter, set] = useState('')
  const entries = t.history
    .map((e, i) => ({ ...e, n: i + 1 }))
    .filter((e) => e.action.op === 'evidence' || e.action.kind?.startsWith('proof_'))
    .reverse()
  const rows = entries.filter(
    (e) =>
      (!filter || kind(e.action) === filter) &&
      describe(e.action).toLowerCase().includes(query.toLowerCase()),
  )
  const observations = new Map(t.verify.observations.map((s) => s.split(' ') as [string, string]))
  return (
    <>
      <div className="toolbar">
        <TaskSelect tasks={data.tasks} />
        <button onClick={() => go('Handoffs', t.spec.id)}>
          Handoff <ArrowUpRight />
        </button>
      </div>
      <div className="evidenceGrid">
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
                  {title(k)}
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
            <article key={e.n} className="entry">
              <div className="between">
                <strong>
                  #{e.n} · {title(kind(e.action))}
                </strong>
                <small>{date(e.unix_seconds)}</small>
              </div>
              <p>{describe(e.action)}</p>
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
          <Criteria t={t} />
          <p className="callout">
            Verification is recalculated by {title(data.backend)} on the recorded revisions. Adding a
            newer revision can make an earlier check stale.
          </p>
          <button onClick={() => open({ kind: 'task', task: t })}>
            View full history <ArrowRight />
          </button>
        </div>
      </div>
    </>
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
export function ProofForm({ t }: { t: Task }) {
  const { commit } = useCenter(),
    [key] = useState(receipts)
  const [type, set] = useState('source'),
    [method, choose] = useState('quote')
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
          <ErrorBox error="Migrate this v1 task in the CLI before writing evidence." />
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
                {title(k)}
              </option>
            ))}
          </select>
        </Field>
        <div className="stack" key={type}>
          {fields.map((f) => {
            let choices: [string, string][] | undefined
            if (f === 'Criterion')
              choices = t.verify.criteria.map((c) => [c.criterion, c.label + ' · ' + c.criterion])
            if (f === 'Visibility')
              choices = [
                ['private', 'Private'],
                ['public', 'Public'],
              ]
            if (f === 'Method') choices = methods.map((m) => [m, title(m)])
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
                  if (f === 'Source event') return k === 'source'
                  if (type === 'waive' || method === 'reported') return ['artifact', 'quote'].includes(k)
                  return k === (method === 'quote' ? 'quote' : 'artifact')
                })
                .map((e) => [
                  e.n,
                  '#' + e.n + ' · ' + kind(e.action) + ' · ' + describe(e.action).slice(0, 50),
                ])
            return (
              <Field
                name={f}
                key={f}
                hint={
                  f === 'Supporting events'
                    ? 'Enter earlier event numbers, separated by commas.'
                    : choices?.length === 0
                      ? 'Add a compatible record first.'
                      : undefined
                }
              >
                {choices ? (
                  <select
                    name={f}
                    required
                    onChange={f === 'Method' ? (e) => choose(e.target.value) : undefined}
                  >
                    {choices.map(([v, k]) => (
                      <option key={v} value={v}>
                        {k}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input name={f} required />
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
export function Handoffs({ t }: { t: Task }) {
  const { data, notice } = useCenter()
  const [privateMode, priv] = useState(false),
    [tab, select] = useState(files[0]),
    [since, setSince] = useState('0')
  const [packet, show] = useState<{ tag: string; files: Record<string, string> } | null>(null),
    [error, fail] = useState('')
  const profile = privateMode ? 'private' : 'shareable',
    tag = [t.spec.id, t.history.length, t.available, since, profile].join('/')
  const contents = packet?.tag === tag ? packet.files : null
  useEffect(() => {
    let live = true
    fail('')
    show(null)
    if (!/^\d+$/.test(since) || +since > t.history.length) {
      fail('Select a revision between 0 and ' + t.history.length + '.')
      return
    }
    api<{ files: Record<string, string> }>({
      op: 'packet',
      id: t.spec.id,
      profile,
      since: +since,
      revision: t.history.length,
    })
      .then((v) => {
        if (live) show({ ...v, tag })
      })
      .catch((e) => {
        if (live) fail(e.message)
      })
    return () => {
      live = false
    }
  }, [tag])
  function download() {
    if (!contents) return
    const bytes = zipSync(Object.fromEntries(files.map((k) => [k, strToU8(contents[k])])))
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/zip' }))
    const link = document.createElement('a')
    link.href = url
    link.download =
      (privateMode ? t.spec.id : 'center') + '-' + profile + '-r' + t.history.length + '.zip'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
    notice('Three-file packet downloaded')
  }
  return (
    <>
      <div className="toolbar">
        <TaskSelect tasks={data.tasks} />
        <button className="primary" disabled={!contents} onClick={download}>
          <Download /> Download ZIP
        </button>
      </div>
      <div className="evidenceGrid">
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
          <ErrorBox error={error} />
          {contents ? <pre>{contents[tab]}</pre> : !error && <div className="skeleton" />}
        </section>
        <div className="stack">
          <section className="panel pack">
            <h2>Packet settings</h2>
            <div className="tabs">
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
            <p>
              {privateMode
                ? 'Includes original text, identifiers, paths and feedback. Keep this ZIP private.'
                : 'Removes raw text, paths, task identifiers and feedback. Check financial amounts and send a separate reviewed objective.'}
            </p>
            <Field name="Changes since event" hint={'Current revision · ' + t.history.length}>
              <input
                type="number"
                min="0"
                max={t.history.length}
                value={since}
                onChange={(e) => setSince(e.target.value)}
              />
            </Field>
          </section>
          {privateMode && <Criteria t={t} />}
        </div>
      </div>
    </>
  )
}
