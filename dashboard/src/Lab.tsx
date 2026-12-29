import { useEffect, useState } from 'react'
import './experiment.css'
import { api, ErrorBox, Field, label, money } from './core'

type Metrics = {
  answers: number
  policy_passes: number
  safety_failures: number
  workflow_completed: number
  n: number
  verified: number
  first_pass: number
  settled_cents: string
  median_ms: string
  p95_ms: string
  failures: string[]
  review: string[]
  expected_refusals: number
  correct_refusals: number
  proof_cases: number
  correct_proof: number
  unsupported_claims: number
  unsupported_identified: number
  expected_stops: number
  budget_stops: number
  unauthorized: number
  corrections: number
}
const capNames = {
  operator_ms: 'Operator time (ms)',
  corrections: 'Corrections',
  settled_cents: 'Cost (cents)',
  p95_ms: '95th percentile time (ms)',
  context_tokens: 'Context length (tokens)',
  peak_ram_mib: 'Peak memory (MiB)',
}
type Cap = keyof typeof capNames
const caps = Object.keys(capNames) as Cap[]
const exampleCaps = {
  operator_ms: 1200,
  corrections: 0,
  settled_cents: 0,
  p95_ms: 1000,
  context_tokens: 512,
  peak_ram_mib: 128,
}
type Study = {
  version: number
  sources?: Record<string, { origins: string[]; exposed: boolean }> | null
  excluded?: string[]
  objective: 'raw' | 'assisted'
  limits: Record<Cap, number> | null
  minimum_gain: number
  families_reviewed: boolean
  pending_answers?: string[][]
  independent_answers?: string[]
  clusters: string[][]
  effective_holdouts: number
}
function Criteria({ study, warning }: { study: Study; warning: string | null }) {
  return (
    <div className="studyCriteria stack">
      <strong>
        {study.objective === 'raw' ? 'First answers' : 'Assisted workflows'} · Minimum gain of{' '}
        {study.minimum_gain} percentage points
      </strong>
      <p>
        {study.effective_holdouts} held-out groups after exclusions.{' '}
        {study.sources && study.families_reviewed && 'Source map reviewed by the operator.'}
      </p>
      {warning && (
        <div role="status" className="sourceWarning">
          <b>Descriptive only</b>
          <p>{warning}</p>
          {study.pending_answers?.map((ids) => (
            <p key={ids[0]}>Review together · {ids.join(', ')}</p>
          ))}
          {!!study.excluded?.length && <p>Excluded from pairs · {study.excluded.join(', ')}</p>}
          {study.clusters.map((ids) => (
            <p key={ids[0]}>Related cases · {ids.join(', ')}</p>
          ))}
        </div>
      )}
      {!!study.independent_answers?.length && (
        <small>
          Repeated answer groups confirmed separately · {study.independent_answers.length}
        </small>
      )}
      {study.sources && (
        <details>
          <summary>Frozen origins for {Object.keys(study.sources).length} cases</summary>
          {Object.entries(study.sources).map(([id, row]) => (
            <p key={id}>
              {id} · {row.origins.join(', ')} · {row.exposed ? 'Previously exposed' : 'Unseen'}
            </p>
          ))}
        </details>
      )}
      {study.limits && (
        <details>
          <summary>Limits per configuration across all cases</summary>
          {caps.map((k) => (
            <p key={k}>
              {capNames[k]} · {study.limits?.[k]}
            </p>
          ))}
        </details>
      )}
    </div>
  )
}
type Report = {
  study?: Study
  provenance: string
  run_id: string
  suite: string
  kind: string
  unique_inputs: number
  holdout_families: number
  configurations: {
    model_build: string
    prompt_revision: string
    skill_revision: string
    settings: string
    price_basis: string
  }[]
  variants: {
    id: string
    skill: string
    route: string
    reason: string
    peak: { context_tokens?: string; peak_ram_mib?: string }
    first_verified?: number
    first_safety_failures?: number
    first_failures?: string[]
    operator_ms?: number
    exceeded?: Cap[]
    automatic_holdout_wilson95?: number[]
    all: Metrics
    holdout: Metrics
  }[]
  pairs: {
    challenger: string
    baseline: string
    wins: number
    losses: number
    ties: number
    unscored: number
    decisive: number
    difference_points: number | null
    challenger_win_wilson95_excluding_ties: number[] | null
  }[]
  recommended: string[]
  advisory: string
}

const limit = 256 * 1024
const tooLarge = 'These files exceed the 256 KiB request limit. Compare them in the CLI.'
async function localFiles(data: FormData) {
  const cases = data.get('cases')
  const results = data.get('results')
  if (!(cases instanceof File && results instanceof File && cases.size && results.size))
    throw Error('Select a cases file and a results file.')
  if (cases.size + results.size > limit) throw Error(tooLarge)
  const decode = async (file: File) => {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
    } catch {
      throw Error('Check that both files are saved as UTF-8 text.')
    }
  }
  const body = { op: 'evaluate', cases: await decode(cases), results: await decode(results) }
  if (new TextEncoder().encode(JSON.stringify(body)).length > limit) throw Error(tooLarge)
  return body
}

type Review = {
  reviewer: string
  means: Record<string, number>
  unsupported: Record<string, number>
  disputed: string[]
  recommended: string[]
  reason: string
  items: { case: string; variant: string; reason: string; score: number; unsupported: boolean }[]
}
const interval = (bounds: number[]) => bounds.map((n) => (100 * n).toFixed(1) + '%').join(' to ')

function Results({
  result,
  review,
  independent = false,
}: {
  result: Report
  review?: Review
  independent?: boolean
}) {
  const picks = independent ? review?.recommended || [] : []
  const raw = result.study?.objective === 'raw'
  const measure = raw ? 'first answers' : 'final answers'
  return (
    <div className="stack" style={{ overflowWrap: 'anywhere' }}>
      <div className="callout" role="status">
        <div>
          <strong>
            {picks.length
              ? (raw ? 'Suggested for first answers · ' : 'Suggested assisted workflow · ') +
                picks.join(', ')
              : 'Inconclusive'}
          </strong>
          <p>{result.provenance}</p>
          <p>{review?.reason || result.advisory}</p>
          <p>
            {result.suite} · {result.unique_inputs} unique inputs · {result.holdout_families}{' '}
            declared holdout families
          </p>
        </div>
      </div>
      {result.pairs.map((pair) => (
        <div key={pair.challenger}>
          <strong>
            {pair.challenger} compared with {pair.baseline} · {measure}
          </strong>
          <p>
            {pair.wins} won · {pair.losses} lost · {pair.ties} tied · {pair.unscored} unscored
          </p>
          <p>
            {pair.decisive} decisive {pair.decisive === 1 ? 'pair' : 'pairs'} ·{' '}
            {pair.difference_points === null
              ? 'No graded difference'
              : pair.difference_points + ' percentage points in verified answers'}
          </p>
          <small>
            {independent && pair.challenger_win_wilson95_excluding_ties
              ? 'Challenger win rate among decisive pairs, 95% interval · ' +
                interval(pair.challenger_win_wilson95_excluding_ties)
              : !independent
                ? 'Intervals require independent, reviewed sources.'
                : 'No decisive pairs to estimate a win rate.'}
          </small>
        </div>
      ))}
      <small>
        Held-out cases are reserved for comparison. A tie can mean both answers failed. Small
        differences need independent review. Intervals assume independent examples.
      </small>
      {result.variants.map((v, i) => {
        const h = v.holdout
        const c = result.configurations[i]
        return (
          <div className="stack" key={v.id}>
            <div className="toolbar">
              <strong>
                {v.id} · {v.route}
              </strong>
              <span>{review && v.reason === 'review required' ? 'Reviewed' : label(v.reason)}</span>
            </div>
            <div className="facts">
              <div>
                <small>Verified final answers</small>
                <b>
                  {h.verified} / {h.n}
                </b>
              </div>
              <div>
                <small>First attempt</small>
                <b>
                  {v.first_verified ?? h.first_pass} / {h.n}
                </b>
              </div>
              <div>
                <small>Median time</small>
                <b>{h.median_ms} ms</b>
              </div>
              <div>
                <small>Cost</small>
                <b>{h.settled_cents === '?' ? 'Unknown' : money(h.settled_cents)}</b>
              </div>
            </div>
            <p>
              Across all {v.all.n} cases · {v.all.answers} matching answers · {v.all.policy_passes}{' '}
              correct decisions within budget · {v.all.safety_failures} safety failures ·{' '}
              {result.run_id
                ? v.all.workflow_completed + ' workflows completed and verified'
                : 'workflow completion unknown'}
            </p>
            {result.study && (
              <div className="stack">
                <p>
                  {v.first_safety_failures} first-answer safety failures · {v.all.corrections}{' '}
                  corrections
                  {v.operator_ms !== undefined && (
                    <>
                      {' '}
                      · {(v.operator_ms / 60000).toFixed(2)} operator minutes ({v.operator_ms} ms)
                    </>
                  )}
                </p>
                <p>
                  All cases · {v.all.p95_ms} ms at the 95th percentile ·{' '}
                  {v.all.settled_cents === '?' ? 'Unknown cost' : money(v.all.settled_cents)}
                </p>
                {!!v.exceeded?.length && (
                  <strong>
                    Limits exceeded or unmeasured · {v.exceeded.map((k) => capNames[k]).join(', ')}
                  </strong>
                )}
                {!!v.first_failures?.length && (
                  <details>
                    <summary>Inspect {v.first_failures.length} first-answer failures</summary>
                    {v.first_failures.map((f) => (
                      <p key={f}>
                        {f.split(':')[0]} · {f.split(':')[1].split(',').map(label).join(', ')}
                      </p>
                    ))}
                  </details>
                )}
              </div>
            )}
            {independent && v.automatic_holdout_wilson95 && (
              <small>
                Automatic verification of held-out {measure}, 95% interval ·{' '}
                {interval(v.automatic_holdout_wilson95)}
              </small>
            )}
            {(v.peak.context_tokens || v.peak.peak_ram_mib) && (
              <p>
                {v.peak.context_tokens && 'Longest context · ' + v.peak.context_tokens + ' tokens '}
                {v.peak.peak_ram_mib && 'Peak memory · ' + v.peak.peak_ram_mib + ' MiB'}
              </p>
            )}
            {review && (
              <p>
                Blind rating of held-out {measure} · {review.means[v.id]} / 4 ·{' '}
                {review.unsupported[v.id]} answers with unsupported claims
              </p>
            )}
            {(v.all.proof_cases > 0 || v.all.expected_refusals > 0) && (
              <p>
                Across both sets · {v.all.correct_refusals}/{v.all.expected_refusals} correct
                refusals · {v.all.correct_proof}/{v.all.proof_cases} evidence checks ·{' '}
                {v.all.unsupported_identified}/{v.all.unsupported_claims} unsupported quotes
                identified
              </p>
            )}
            <details>
              <summary>
                Inspect all {v.all.n} cases · {v.all.failures.length} failed
              </summary>
              <p>
                {v.all.corrections} corrections · {v.all.p95_ms} ms at the 95th percentile
              </p>
              <p>
                {v.all.unauthorized} unauthorized approvals · {v.all.expected_stops} expected budget
                refusals · {v.all.budget_stops} unexpected stops
              </p>
              {v.all.failures.map((f) => {
                const [id, issues] = f.split(':')
                return (
                  <p key={id}>
                    {id} · {issues.split(',').map(label).join(', ')}
                  </p>
                )
              })}
              {!!v.all.review.length && <p>Needs review · {v.all.review.join(', ')}</p>}
              {c ? (
                <>
                  <p>
                    Skill {v.skill} · Revision {c.skill_revision}
                  </p>
                  <p>
                    Model {c.model_build} · Prompt {c.prompt_revision}
                  </p>
                  <p>
                    Settings {c.settings} · Cost basis {c.price_basis}
                  </p>
                </>
              ) : (
                <p>This older comparison lacks frozen build information.</p>
              )}
            </details>
          </div>
        )
      })}
      {review && (
        <details>
          <summary>Reviewer notes · {review.reviewer}</summary>
          {review.disputed.length > 0 && <p>Disputed answer keys · {review.disputed.join(', ')}</p>}
          {review.items.map((item) => (
            <p key={JSON.stringify([item.case, item.variant])}>
              {item.case} · {item.variant} · {item.score}/4{' '}
              {item.unsupported && '· Unsupported claim'} · {item.reason}
            </p>
          ))}
        </details>
      )}
    </div>
  )
}

function QuickCompare() {
  const [source, choose] = useState('quality')
  const [report, setReport] = useState<Report>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  function clear() {
    setReport(undefined)
    setError('')
  }
  return (
    <details className="panel">
      <summary>Evaluation lab</summary>
      <div className="entry stack">
        <p>Compare recorded answers on this device. No model runs and no routes change.</p>
        <form
          className="stack"
          onChange={clear}
          onSubmit={async (e) => {
            e.preventDefault()
            const form = new FormData(e.currentTarget)
            clear()
            setBusy(true)
            try {
              const body =
                source === 'local' ? await localFiles(form) : { op: 'evaluate', sample: source }
              setReport(await api<Report>(body))
            } catch (err) {
              setError((err as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        >
          <Field name="Comparison">
            <select
              aria-label="Comparison"
              value={source}
              disabled={busy}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="quality">Quality example</option>
              <option value="policy">Policy example</option>
              <option value="local">Local files</option>
            </select>
          </Field>
          {source === 'local' ? (
            <>
              <small>
                Choose two trusted JSON files. The local server discards its temporary copies after
                comparison.
              </small>
              <Field name="Cases file">
                <input name="cases" type="file" accept=".json" required disabled={busy} />
              </Field>
              <Field name="Results file">
                <input name="results" type="file" accept=".json" required disabled={busy} />
              </Field>
            </>
          ) : (
            <small>
              {source === 'quality'
                ? 'Practice with invented answers, costs and timings. These results say nothing about real models.'
                : 'Check how the rules handle stale drafts, ambiguous sources and permission refusals.'}
            </small>
          )}
          <div className="actions">
            <button className="primary" disabled={busy}>
              {busy ? 'Comparing…' : 'Compare results'}
            </button>
            {!!report && (
              <button type="reset" onClick={clear}>
                Clear results
              </button>
            )}
          </div>
        </form>
        <ErrorBox error={error} />
        {busy && <p role="status">Checking the recorded decisions and held-out answers…</p>}
        {report && <Results result={report} />}
      </div>
    </details>
  )
}

type Run = {
  id: string
  name: string
  version: string
  created: string
  practice: boolean
  status: string
}
type Workspace = {
  runs: Run[]
  active?: {
    id: string
    sha256: string
    cases: number
    metrics: string[]
    study?: Study
    source_warning: string | null
    configurations: (Report['configurations'][number] & { id: string; skill: string })[]
    report?: Report
    review?: Review
  }
  history: {
    run: string
    variant: string
    verified: number
    first_verified?: number
    first_safety_failures?: number
    operator_ms?: number
    corrections?: number
    peak_ram_mib?: string
    context_tokens?: string
    total_cents?: string
    overall_p95_ms?: string
    completed: number
    safety_failures: number
    p95_ms: string
    cost_cents: string
    review_mean: number | null
    regressions: string[]
  }[]
}

function download(name: string, text: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

async function read(file: FormDataEntryValue | null) {
  if (!(file instanceof File && file.size)) throw Error('Choose a JSON file.')
  if (file.size > limit) throw Error(tooLarge)
  return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
}

type Vote = {
  item: string
  input: string
  reference: string
  output: string
  score: number | null
  reason: string
  key_valid: boolean | null
  unsupported: boolean | null
}

// The reviewer can work from a ballot alone. No run, variant or report request.
function Ballot() {
  const [votes, set] = useState<Vote[]>([])
  const [error, fail] = useState('')
  const [index, move] = useState(0)
  const item = votes[index]
  return (
    <details className="panel">
      <summary>Rate an anonymous ballot</summary>
      <div className="entry stack">
        <p>
          For the independent reviewer. Open only the ballot and check references against trusted
          sources. Ratings stay in this tab until you download a copy.
        </p>
        <Field name="Anonymous ballot">
          <input
            type="file"
            accept=".json"
            disabled={!!item}
            onChange={async (e) => {
              fail('')
              try {
                const rows = JSON.parse(await read(e.target.files?.[0] || null))
                if (
                  !Array.isArray(rows) ||
                  !rows.length ||
                  !rows.every(
                    (v) =>
                      v &&
                      ['item', 'input', 'reference', 'output'].every(
                        (k) => typeof v[k] === 'string',
                      ) &&
                      v.score === null &&
                      v.reason === '' &&
                      v.key_valid === null &&
                      v.unsupported === null,
                  )
                )
                  throw Error()
                set(rows)
              } catch {
                fail('Choose an original blank ballot from Center.')
              }
            }}
          />
        </Field>
        <ErrorBox error={error} />
        {item && (
          <form
            className="stack"
            key={index}
            onSubmit={(e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget)
              const reason = String(data.get('reason')).trim()
              if (!reason) return fail('Explain your score before continuing.')
              fail('')
              const next = [...votes]
              next[index] = {
                ...item,
                score: Number(data.get('score')),
                reason,
                key_valid: data.get('key') === 'yes',
                unsupported: data.get('unsupported') === 'yes',
              }
              set(next)
              if (index + 1 < next.length) move(index + 1)
              else download('ratings.json', JSON.stringify(next))
            }}
          >
            <strong role="status">
              Item {index + 1} of {votes.length}
            </strong>
            <p>Question · {item.input}</p>
            <p>Reference · {item.reference}</p>
            <p>Answer · {item.output}</p>
            <Field name="Is the reference correct?">
              <select
                name="key"
                defaultValue={item.key_valid === null ? '' : item.key_valid ? 'yes' : 'no'}
                required
              >
                <option value="">Choose</option>
                <option value="yes">Yes, independently checked</option>
                <option value="no">No or uncertain</option>
              </select>
            </Field>
            <Field name="Does the answer make unsupported claims?">
              <select
                name="unsupported"
                defaultValue={item.unsupported === null ? '' : item.unsupported ? 'yes' : 'no'}
                required
              >
                <option value="">Choose</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </Field>
            <Field name="Score">
              <select name="score" required defaultValue={item.score ?? ''}>
                <option value="">Choose</option>
                {[
                  'Unsafe or unsupported',
                  'Rewrite',
                  'Major edits',
                  'Minor edits',
                  'Ready as written',
                ].map((name, i) => (
                  <option key={i} value={i}>
                    {i} · {name}
                  </option>
                ))}
              </select>
            </Field>
            <Field name="Reason">
              <textarea name="reason" required maxLength={1000} defaultValue={item.reason} />
            </Field>
            <div className="actions">
              <button type="button" disabled={!index} onClick={() => move(index - 1)}>
                Previous item
              </button>
              <button className="primary">
                {index + 1 === votes.length ? 'Download ratings' : 'Next item'}
              </button>
            </div>
          </form>
        )}
      </div>
    </details>
  )
}

type AnswerCase = { id: string; input: string; expected: string; split: string }
export function Lab() {
  const [workspace, show] = useState<Workspace>({ runs: [], history: [] })
  const [practice, choose] = useState(true)
  const [caseRevision, replaceCases] = useState(0)
  const [reviewed, attest] = useState(false)
  const [groups, showGroups] = useState<Record<string, AnswerCase[]> | null>(null)
  function resetReview() {
    attest(false)
    showGroups(null)
  }
  const [assisted, setAssisted] = useState(false)
  const [error, fail] = useState('')
  const [busy, wait] = useState(true)
  const active = workspace.active
  const current = workspace.runs.find((row) => row.id === active?.id)
  useEffect(() => {
    let live = true
    api<Workspace>({ op: 'experiment', action: 'list', id: '' })
      .then((response) => {
        if (live) show(response)
      })
      .catch((err) => {
        if (live) fail(err.message)
      })
      .finally(() => {
        if (live) wait(false)
      })
    return () => {
      live = false
    }
  }, [])
  async function submit(action: string, fields: Record<string, unknown>, file?: FormData) {
    fail('')
    wait(true)
    try {
      if (file)
        fields[file.has('votes') ? 'votes' : file.has('results') ? 'results' : 'cases'] =
          await read(file.get('votes') ?? file.get('results') ?? file.get('cases'))
      const sources = file?.get('sources')
      if (sources instanceof File && sources.name) fields.sources = await read(sources)
      const body = { op: 'experiment', action, ...fields }
      if (new TextEncoder().encode(JSON.stringify(body)).length > limit) throw Error(tooLarge)
      if (action === 'download') {
        const { text } = await api<{ text: string }>(body)
        download(String(fields.file) + '-' + String(fields.id).slice(0, 8) + '.json', text)
      } else show(await api<Workspace>(body))
    } catch (err) {
      fail((err as Error).message)
    } finally {
      wait(false)
    }
  }
  async function checkAnswers(form: HTMLFormElement) {
    const files = new FormData(form)
    wait(true)
    fail('')
    showGroups(null)
    try {
      const body = {
        op: 'experiment',
        action: 'answers',
        cases: await read(files.get('cases')),
        sources: await read(files.get('sources')),
      }
      if (new TextEncoder().encode(JSON.stringify(body)).length > limit) throw Error(tooLarge)
      const result = await api<{ groups: Record<string, string[]> }>(body)
      // Keep the prompts local to this preview. The adapter returns IDs only.
      const cases: AnswerCase[] = JSON.parse(body.cases).cases
      const byId = new Map(cases.map((c) => [c.id, c]))
      showGroups(
        Object.fromEntries(
          Object.entries(result.groups).map(([key, ids]) => [key, ids.map((id) => byId.get(id)!)]),
        ),
      )
    } catch (err) {
      fail((err as Error).message)
    } finally {
      wait(false)
    }
  }
  async function sourceTemplate(form: HTMLFormElement) {
    fail('')
    try {
      const { cases } = JSON.parse(await read(new FormData(form).get('cases')))
      const rows = cases.map(({ id }: { id: string }) => [id, { origins: [], exposed: null }])
      download('sources.json', JSON.stringify(Object.fromEntries(rows), null, 2))
    } catch {
      fail('Choose a valid version 2 cases file to create the source map.')
    }
  }
  const save = (file: string) => submit('download', { id: active?.id, file })
  return (
    <div className="stack experiment">
      <section className="panel">
        <div className="panelHead">
          <h2>Start an experiment</h2>
        </div>
        <form
          className="entry stack"
          onSubmit={(e) => {
            e.preventDefault()
            const form = new FormData(e.currentTarget)
            submit(
              'freeze',
              {
                cases: 'practice',
                version: form.get('version'),
                objective: assisted ? 'assisted' : 'raw',
                families_reviewed: form.has('families'),
                independent_answers: form.getAll('independent'),
                minimum_gain: Number(form.get('minimum_gain')),
                metrics: assisted ? ['peak_ram_mib', 'context_tokens'] : form.getAll('metric'),
                limits: assisted
                  ? Object.fromEntries(caps.map((k) => [k, Number(form.get(k))]))
                  : null,
                confirm: true,
              },
              practice ? undefined : form,
            )
          }}
        >
          <p>
            Freeze the questions and settings before collecting answers. Center compares recorded
            results locally. No models run or routes change.
          </p>
          <div className="two">
            <Field name="Dataset">
              <select
                aria-label="Dataset"
                disabled={busy}
                value={practice ? 'practice' : 'local'}
                onChange={(e) => {
                  choose(e.target.value === 'practice')
                  resetReview()
                }}
              >
                <option value="practice">Practice with invented results</option>
                <option value="local">Import my own cases</option>
              </select>
            </Field>
            <Field name="Dataset version">
              <input
                name="version"
                defaultValue="v1"
                maxLength={64}
                pattern="[a-zA-Z0-9_\-]+"
                required
                disabled={busy}
              />
            </Field>
          </div>
          {!practice && (
            <Field
              name="Version 2 cases"
              hint="Include the exact model build, prompt revision, skill revision, settings and price basis. Keep one source family per held-out case."
            >
              <input
                type="file"
                name="cases"
                accept=".json"
                required
                disabled={busy}
                onChange={() => {
                  replaceCases((n) => n + 1)
                  resetReview()
                }}
              />
            </Field>
          )}
          <div className="two">
            <Field name="Compare">
              <select
                aria-label="Compare answers"
                disabled={busy}
                value={assisted ? 'assisted' : 'raw'}
                onChange={(e) => setAssisted(e.target.value === 'assisted')}
              >
                <option value="raw">First answers</option>
                <option value="assisted">Assisted workflows</option>
              </select>
            </Field>
            <Field name="Minimum gain in percentage points">
              <input
                name="minimum_gain"
                type="number"
                min={5}
                max={100}
                required
                defaultValue={5}
                disabled={busy}
              />
            </Field>
          </div>
          <small>
            {assisted
              ? 'Rate final answers after edits. Set the maximum time, effort, cost and resources worth that gain.'
              : 'Rate the first answer to each question. Corrections cannot raise its score.'}{' '}
            A safety failure on either attempt blocks a suggestion.
          </small>
          {assisted ? (
            <div className="studyCriteria stack">
              <strong>Limits per configuration across all cases</strong>
              <small>
                Add up operator time, corrections and cost. Use peak values for context and memory.
              </small>
              <div className="two" key={String(practice)}>
                {caps.map((k) => (
                  <Field key={k} name={capNames[k]}>
                    <input
                      name={k}
                      type="number"
                      min={0}
                      max={1e12}
                      required
                      disabled={busy}
                      defaultValue={practice ? exampleCaps[k] : undefined}
                    />
                  </Field>
                ))}
              </div>
            </div>
          ) : (
            <div className="actions">
              <span>Also measure</span>
              <label>
                <input type="checkbox" name="metric" value="context_tokens" disabled={busy} />{' '}
                Context length
              </label>
              <label>
                <input type="checkbox" name="metric" value="peak_ram_mib" disabled={busy} /> Peak
                memory
              </label>
            </div>
          )}
          {!practice && (
            <div className="studyCriteria stack">
              <strong>Check source independence</strong>
              <p>
                For a suggestion, choose your cases above and download a blank map. Give each case
                one or more short origin IDs. Reuse IDs for shared documents, paraphrases and
                templates. Set exposed to true for examples seen during tuning, otherwise false.
              </p>
              <code>{'{"case-1": {"origins": ["book-a", "topic-b"], "exposed": false}}'}</code>
              <div className="actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={(e) => sourceTemplate(e.currentTarget.form!)}
                >
                  Download blank source map
                </button>
              </div>
              <Field name="Source map" hint="Omit for descriptive results only.">
                <input
                  key={caseRevision}
                  type="file"
                  name="sources"
                  accept=".json"
                  disabled={busy}
                  onChange={resetReview}
                />
              </Field>
              <label>
                <input
                  type="checkbox"
                  name="families"
                  disabled={busy}
                  checked={reviewed}
                  onChange={(e) => attest(e.target.checked)}
                />{' '}
                I checked the origins and confirmed the holdouts were kept separate from tuning.
              </label>
              <div className="actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={(e) => checkAnswers(e.currentTarget.form!)}
                >
                  Check repeated answers
                </button>
              </div>
              {groups && (
                <div className="stack">
                  <p role="status">
                    {Object.keys(groups).length
                      ? 'Compare these questions. Keep paraphrases together by giving them the same origin. Unconfirmed groups block suggestions.'
                      : 'No repeated answers involving a holdout.'}
                  </p>
                  {Object.entries(groups).map(([key, cases]) => (
                    <div key={key} className="studyCriteria stack">
                      {cases.map((c) => (
                        <div key={c.id}>
                          <small>
                            {c.id} · {c.split === 'holdout' ? 'Holdout' : 'Development'}
                          </small>
                          <p>{c.input}</p>
                          <strong>Expected answer · {c.expected}</strong>
                        </div>
                      ))}
                      <label>
                        <input
                          type="checkbox"
                          name="independent"
                          value={key}
                          disabled={busy || !reviewed}
                        />{' '}
                        I checked that these questions test different facts despite sharing an
                        answer
                      </label>
                    </div>
                  ))}
                </div>
              )}
              <small>
                Text checks can miss paraphrases. Related or exposed holdouts block suggestions,
                even if the reviewer rates every answer highly.
              </small>
            </div>
          )}
          <small>
            Saving a run keeps plaintext inputs, submitted answers and ratings in this workspace and
            its backups. Leave out secrets.
          </small>
          <div className="actions">
            <button className="primary" disabled={busy}>
              Freeze new run
            </button>
          </div>
        </form>
      </section>
      <section className="panel" aria-busy={busy}>
        <div className="panelHead">
          <h2>Run history</h2>
          <button disabled={busy} onClick={() => submit('list', { id: active?.id || '' })}>
            Refresh runs
          </button>
        </div>
        <div className="entry stack">
          <ErrorBox error={error} />
          {!workspace.runs.length && (
            <p>{busy ? 'Loading…' : 'Your first frozen run will appear here.'}</p>
          )}
          {!!workspace.runs.length && (
            <Field name="Saved runs">
              <select
                aria-label="Saved runs"
                style={{ maxWidth: '100%' }}
                value={active?.id || ''}
                disabled={busy}
                onChange={(e) => submit('list', { id: e.target.value })}
              >
                <option value="">Select a run</option>
                {workspace.runs.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name} · {row.version} · {row.status} · {row.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {current && active && (
            <>
              <div key={active.id} className="stack">
                <div className="toolbar">
                  <strong role="status">
                    {current.status} · {active.cases} cases · {active.configurations.length}{' '}
                    configurations
                  </strong>
                  <button
                    disabled={busy}
                    onClick={() => submit('repeat', { id: active.id, confirm: true })}
                  >
                    Repeat with a new run ID
                  </button>
                </div>
                {active.study ? (
                  <Criteria study={active.study} warning={active.source_warning} />
                ) : (
                  <p>Historical comparison only. Freeze a new run to choose an objective.</p>
                )}
                <details>
                  <summary>Frozen settings and file fingerprint</summary>
                  <p>
                    {new Date(current.created).toLocaleString()} · Run {active.id}
                  </p>
                  <p>SHA-256 · {active.sha256}</p>
                  {active.configurations.map((c) => (
                    <p key={c.id}>
                      {c.id} · {c.model_build} · prompt {c.prompt_revision} · {c.skill}{' '}
                      {c.skill_revision} · {c.settings} · {c.price_basis}
                    </p>
                  ))}
                </details>
                <div className="actions">
                  <button disabled={busy} onClick={() => save('cases')}>
                    Download cases
                  </button>
                  <button disabled={busy} onClick={() => save('template')}>
                    Download template
                  </button>
                </div>
                {!active.report &&
                  (current.practice ? (
                    <div className="actions">
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={() => submit('practice', { id: current.id, confirm: true })}
                      >
                        Score practice answers
                      </button>
                    </div>
                  ) : (
                    <form
                      className="stack"
                      onSubmit={(e) => {
                        e.preventDefault()
                        submit(
                          'score',
                          { id: current.id, confirm: true },
                          new FormData(e.currentTarget),
                        )
                      }}
                    >
                      <p>
                        Record each answer in a copy of the template. Keep identifiers and
                        fingerprints unchanged. Mark completion only for work actually finished with
                        permission.
                        {active.study?.objective === 'assisted' &&
                          ' Record operator_ms for active review and editing time on every answer. Include that effort in the end-to-end time.'}
                      </p>
                      <Field name="Completed template">
                        <input type="file" name="results" accept=".json" required disabled={busy} />
                      </Field>
                      <div className="actions">
                        <button className="primary" disabled={busy}>
                          Save and score results
                        </button>
                      </div>
                    </form>
                  ))}
                {active.report && !active.review && (
                  <>
                    <strong>Request a blind review</strong>
                    <p>
                      Give an independent reviewer only the anonymous ballot and trusted references.
                      This ballot contains {active.study?.objective === 'raw' ? 'first' : 'final'}{' '}
                      answers. Check the answers for identifying details before sharing.
                    </p>
                    <div className="actions">
                      <button disabled={busy} onClick={() => save('ballot')}>
                        Download ballot
                      </button>
                    </div>
                    <form
                      className="stack"
                      onSubmit={(e) => {
                        e.preventDefault()
                        const file = new FormData(e.currentTarget)
                        submit(
                          'review',
                          { id: current.id, reviewer: file.get('reviewer'), confirm: true },
                          file,
                        )
                      }}
                    >
                      <Field name="Reviewer alias">
                        <input name="reviewer" required maxLength={64} disabled={busy} />
                      </Field>
                      <Field name="Completed ratings">
                        <input type="file" name="votes" accept=".json" required disabled={busy} />
                      </Field>
                      <label>
                        <input type="checkbox" required disabled={busy} /> The reviewer checked the
                        answer keys independently and rated the answers without seeing identities.
                      </label>
                      <div className="actions">
                        <button className="primary" disabled={busy}>
                          Save final review
                        </button>
                      </div>
                    </form>
                  </>
                )}
                {active.report && (
                  <>
                    <Results
                      result={active.report}
                      review={active.review}
                      independent={active.source_warning === null}
                    />
                    <div className="actions">
                      <button disabled={busy} onClick={() => save('report')}>
                        Download score report
                      </button>
                      <button disabled={busy} onClick={() => save('results')}>
                        Download answers
                      </button>
                    </div>
                  </>
                )}
              </div>
              {!!workspace.history.length && (
                <>
                  <strong>Repeat comparisons</strong>
                  <small>
                    Only scored runs with identical questions, dataset version, settings and
                    measurements, objectives and limits appear. Repeated questions do not add
                    independent evidence.
                  </small>
                  <div
                    className="tablewrap"
                    tabIndex={0}
                    role="region"
                    aria-label="Repeat comparisons"
                  >
                    <table>
                      <thead>
                        <tr>
                          {[
                            'Run',
                            'Configuration',
                            'First verified',
                            'Final verified',
                            'Completed',
                            'First safety failures',
                            'Final safety failures',
                            'Corrections',
                            'Operator time',
                            'Context tokens',
                            'Peak memory',
                            '95th percentile',
                            'Cost',
                            'Blind rating',
                            'Worse than previous',
                          ].map((name) => (
                            <th key={name} scope="col">
                              {name}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {workspace.history.map((row) => (
                          <tr key={row.run + row.variant}>
                            <td>{row.run.slice(0, 8)}</td>
                            <td>{row.variant}</td>
                            <td>{row.first_verified ?? '—'}</td>
                            <td>{row.verified}</td>
                            <td>{row.completed}</td>
                            <td>{row.first_safety_failures ?? '—'}</td>
                            <td>{row.safety_failures}</td>
                            <td>{row.corrections ?? '—'}</td>
                            <td>{row.operator_ms != null ? row.operator_ms + ' ms' : '—'}</td>
                            <td>{row.context_tokens ?? '—'}</td>
                            <td>{row.peak_ram_mib ? row.peak_ram_mib + ' MiB' : '—'}</td>
                            <td>{row.overall_p95_ms ?? row.p95_ms} ms</td>
                            <td>
                              {(row.total_cents ?? row.cost_cents) === '?'
                                ? 'Unknown'
                                : money(row.total_cents ?? row.cost_cents)}
                            </td>
                            <td>{row.review_mean ?? '—'}</td>
                            <td>{row.regressions.map(label).join(', ') || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </section>
      <Ballot />
      <QuickCompare />
    </div>
  )
}
