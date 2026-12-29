import { useState } from 'react'
import { api, ErrorBox, Field, label, money } from './core'

type Metrics = {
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
type Report = {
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

function Results({ result }: { result: Report }) {
  const picks = result.recommended
  return (
    <div className="stack" style={{ overflowWrap: 'anywhere' }}>
      <div className="callout" role="status">
        <div>
          <strong>
            {picks.length
              ? (picks.length === 1 ? 'Advisory choice · ' : 'Tied · ') + picks.join(', ')
              : 'No recommendation'}
          </strong>
          <p>
            {result.advisory.startsWith('Pilot only')
              ? 'At least two options must qualify. Compare verified answers first, then first attempts and cost.'
              : label(result.advisory)}
          </p>
          <p>
            {result.suite} · {result.unique_inputs} unique inputs · {result.holdout_families}{' '}
            held-out groups
          </p>
        </div>
      </div>
      {result.pairs.map((pair) => (
        <div key={pair.challenger}>
          <strong>
            {pair.challenger} compared with {pair.baseline}
          </strong>
          <p>
            {pair.wins} won · {pair.losses} lost · {pair.ties} tied · {pair.unscored} awaiting
            review
          </p>
        </div>
      ))}
      <small>
        Held-out cases are reserved for comparison. A tie can mean both answers failed. Small
        differences need independent review.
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
              <span>{label(v.reason)}</span>
            </div>
            <div className="facts">
              <div>
                <small>Verified</small>
                <b>
                  {h.verified} / {h.n}
                </b>
              </div>
              <div>
                <small>First attempt</small>
                <b>
                  {h.first_pass} / {h.n}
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
      <p>
        For a blind review, freeze the cases before collecting results. The local guide in
        <code> docs/insights.md </code> explains how to generate anonymous ballots, compare
        uncertainty and track repeated runs.
      </p>
    </div>
  )
}

export function Lab() {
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
