import { useState } from 'react'
import { Search, ArrowUpRight, ArrowRight } from 'lucide-react'
import {
  useCenter,
  useTaskDetail,
  RequiredTest,
  testDescription,
  Check,
  Action,
  Task,
  Overlay,
  Form,
  Field,
  value,
  recordName,
  title,
  Status,
  statusLabel,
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

export function Coverage({ t }: { t: Task }) {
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
export function SupportReview({ t, jump }: { t: Task; jump?: (n: string) => void }) {
  const { go } = useCenter()
  const pending = [...observationMap(t)].filter(
    ([, s]) => s === 'critical_review' || s === 'review_support',
  )
  if (!pending.length) return null
  const required = pending.filter(([, s]) => s === 'critical_review').length
  return (
    <section className="proof-review">
      <strong>
        {required > 0 ? 'Required claims need review' : 'Recheck supporting evidence'}
      </strong>
      <p>
        {required > 0
          ? 'Work that depends on this task is waiting. Record a new claim with current evidence, then withdraw the outdated claim with a reason.'
          : 'Some claims or decisions refer to evidence that changed or failed. These links are advisory and do not block dependent work.'}
      </p>
      {jump ? (
        <div>
          {pending.map(([id, status]) => (
            <button className="link" key={id} onClick={() => jump(id.slice(1))}>
              {id} ·{' '}
              {status === 'critical_review'
                ? 'Required claim'
                : recordName(kind(t.history[Number(id.slice(1)) - 1].action))}
            </button>
          ))}
        </div>
      ) : (
        <button className="link" onClick={() => go('Evidence', t.spec.id)}>
          Review {pending.length === 1 ? 'record' : 'records'} in Evidence <ArrowRight />
        </button>
      )}
    </section>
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
  const links = new Map<number, Set<number>>()
  const latest = new Map<string, number>()
  function connect(from: number, to: number) {
    for (const [a, b] of [
      [from, to],
      [to, from],
    ]) {
      if (!links.has(a)) links.set(a, new Set())
      links.get(a)!.add(b)
    }
  }
  t.history.forEach(({ action: a }, i) => {
    if (a.op !== 'record') return
    const args = a.args
    if (a.kind === 'proof_source' || a.kind === 'proof_artifact') {
      const key = a.kind + '/' + args[0]
      const previous = latest.get(key)
      if (previous) connect(i + 1, previous)
      latest.set(key, i + 1)
    }
    const references =
      a.kind === 'proof_claim' || a.kind === 'proof_critical'
        ? args.slice(1)
        : a.kind === 'proof_decision'
          ? args.slice(4)
          : a.kind === 'proof_flag'
            ? [args[1], args[4]]
            : ['proof_waive', 'proof_check'].includes(a.kind)
              ? [args[1]]
              : ['proof_correct', 'proof_resolve_flag', 'proof_quote'].includes(a.kind)
                ? [args[0]]
                : []
    for (const ref of references) if (ref) connect(i + 1, Number(ref))
  })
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
            {links.has(e.n) && (
              <div className="actions">
                <small>Related records</small>
                {[...links.get(e.n)!].map((id) => (
                  <button className="link" key={id} onClick={() => jump(String(id))}>
                    {e.n > id ? 'Uses' : 'Referenced by'} #{id} ·{' '}
                    {recordName(kind(t.history[id - 1].action))}
                    {observations.has('#' + id) && ' · ' + statusLabel(observations.get('#' + id)!)}
                  </button>
                ))}
              </div>
            )}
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
        <SupportReview t={t} jump={jump} />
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
  critical: ['Claim', 'Supporting events'],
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
            if (f === 'Supporting events') {
              const ids = d.getAll(f).map(String)
              if (!ids.length || ids.length > 32) throw Error('Choose 1 to 32 supporting records.')
              return ids
            }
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
        {type === 'critical' && (
          <p className="callout">
            If any linked evidence changes or fails, this task and dependent work wait for review. A
            regular claim is advisory.
          </p>
        )}
        <div className="stack" key={choice}>
          {fields.map((f) => {
            if (f === 'Supporting events') {
              const allowed = type === 'decision' ? ['claim', 'critical'] : []
              const options = prior
                .filter(
                  (e) =>
                    ['source', 'quote', 'artifact', 'check', ...allowed].includes(kind(e.action)) &&
                    ['current', 'unique', 'checked', 'critical_current'].includes(
                      observations.get('#' + e.n) || '',
                    ),
                )
                .reverse()
              return (
                <fieldset key={f}>
                  <legend>Supporting records</legend>
                  <small>
                    {options.length
                      ? 'Choose 1 to 32 current records. These links stay on the selected versions.'
                      : 'Add a current source, quote, draft or passing check first.'}
                  </small>
                  <div className="choices stack support-picker">
                    {options.map(({ n, action }) => (
                      <label key={n}>
                        <input type="checkbox" name={f} value={n} />
                        <span>
                          #{n} · {recordName(kind(action))} ·{' '}
                          {action.args?.slice(0, 3).join(' · ').slice(0, 100)}
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )
            }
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
                hint={choices?.length === 0 ? 'Add a compatible record first.' : undefined}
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
