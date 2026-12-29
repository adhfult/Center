import { useEffect, useRef, useState } from 'react'
import { api, ErrorBox, Field, type Task, useCenter } from './core'
import './critique.css'

type Span = { start: number; end: number; text: string }
type Finding = {
  origin: 'model' | 'operator' | 'local'
  criterion: string
} & ({ status: 'none' } | { status: 'conflict'; support: Span; contrary: Span })
type Session = {
  session: string
  pin: { criteria: Record<string, string>; proposal: string; version: string }
  ratings: Record<string, string>
  excerpts: Record<string, string>
  support?: Record<string, {focus: string; reason: string}>
  findings: Finding[]
  attempts: { id: string; status: string; ids: string[]; mode: string; size: number }[]
  decisions: { finding: number; verdict: string; reason: string }[]
}
type Preview = {
  context: { criteria: Record<string, string>; mode: 'critique' | 'challenge' }
  attempt: string
  size: number
}
type Range = [number, number]

export function Critique({ t }: { t: Task }) {
  const { data, go } = useCenter()
  const [proposal, write] = useState('')
  const [review, update] = useState<Session>()
  const [preview, show] = useState<Preview>()
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [selection, select] = useState<string[]>()
  const [manual, edit] = useState('')
  const [ranges, mark] = useState<[Range?, Range?]>([])
  const [consent, allow] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const generation = useRef(0)
  const active = useRef('')
  const running = useRef('')
  const request = { id: t.spec.id, revision: t.history.length, balance: t.available, funding: t.funding, proposal }
  const entries = t.verify.criteria
  const unfinished = entries.map(e => e.criterion).filter(id => !review?.ratings[id])
  const chosen = selection ?? unfinished.slice(0, 3)
  const checked = entries.length - unfinished.length
  const failed = review?.attempts.some(a => a.mode === 'critique' && a.status !== 'complete' &&
    a.ids.some(id => unfinished.includes(id)))

  function discard() {
    generation.current++
    if (active.current)
      void api({ op: 'review', action: 'close', session: active.current }).catch(() => {})
    active.current = ''
    running.current = ''
  }
  useEffect(() => () => discard(), [])

  async function act(action: string, extra: object = {}) {
    const token = ++generation.current
    wait(true)
    fail('')
    show(undefined)
    allow(false)
    try {
      if (!active.current) {
        const s = await api<Session>({ op: 'review', action: 'start', ...request })
        if (token !== generation.current) {
          void api({ op: 'review', action: 'close', session: s.session }).catch(() => {})
          return
        }
        active.current = s.session
        update(s)
      }
      const base = { op: 'review', ...request, session: active.current }
      if (action === 'preview') {
        const prompt = await api<Preview>({ ...base, action, ...extra })
        if (token === generation.current) show(prompt)
      } else {
        if (action === 'run') running.current = preview!.attempt
        const s = await api<Session>(action === 'run'
          ? { ...base, op: 'reviewRun', ...preview, confirm: true }
          : { ...base, action, ...extra })
        if (token !== generation.current) return
        update(s)
        if (action === 'run') select(undefined)
        if (action === 'manual') { edit(''); mark([]) }
        if (action === 'export') {
          const { session: _, ...record } = s
          const url = URL.createObjectURL(new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' }))
          const link = document.createElement('a')
          link.download = 'private-review-' + t.spec.id + '.json'
          link.href = url
          link.click()
          setTimeout(() => URL.revokeObjectURL(url), 1000)
        }
      }
    } catch (e) {
      if (token !== generation.current) return
      fail((e as Error).message)
      if (active.current) {
        try {
          const s = await api<Session>({ op: 'review', action: 'status', session: active.current, ...request })
          if (token === generation.current) update(s)
        } catch {
          if (token === generation.current) {
            discard()
            update(undefined)
            select(undefined)
            wait(false)
            fail('Review unavailable or out of date. Start again with the current proposal.')
          }
        }
      }
    } finally {
      if (token === generation.current) { running.current = ''; wait(false) }
    }
  }

  function capture(n: 0 | 1) {
    const field = input.current!
    const index = (i: number) => Array.from(proposal.slice(0, i)).length
    const start = index(field.selectionStart), end = index(field.selectionEnd)
    if (start === end) return fail('Highlight a passage in the proposal first.')
    const next: [Range?, Range?] = [...ranges]
    next[n] = [start, end]
    mark(next)
    fail('')
  }

  return <details className="guideSection reviewDesk">
    <summary>Independent proposal review</summary>
    <p>Compare two passages yourself or look for conflicting quantities on this device.
      Reviews never pass tests or authorize work. Closing Task guide clears the session.</p>
    <Field name="Proposal for review">
      <textarea rows={5} ref={input} value={proposal} disabled={busy} onChange={e => {
        discard()
        write(e.target.value)
        update(undefined)
        show(undefined)
        edit('')
        mark([])
        fail('')
        select(undefined)
        allow(false)
      }} />
    </Field>
    {data.reviewModel ? <p>Review up to three requirements per request with {data.reviewModel}.
      Only the preview goes to the local model. Check the full proposal for missing context.</p> :
      <p>Offline review is available. Start Center with a local reviewer to request a second opinion.</p>}
    <div role="status">
      {review && <strong>Advisory review</strong>}
      <p>{checked} of {entries.length} reviewed by model{unfinished.length > 0 && ' · Incomplete'}</p>
    </div>
    <fieldset disabled={busy} className="reviewItems">
      <legend>Requirements</legend>
      {entries.map(({ criterion: id, label }) => {
        const rating = review?.ratings[id]
        const conflict = review?.findings.some(f => f.criterion === id && f.status === 'conflict')
        return <article className="insightRow" key={id}>
          <label>
            {data.reviewModel && !rating && <input type="checkbox" checked={chosen.includes(id)}
              disabled={!chosen.includes(id) && chosen.length >= 3}
              onChange={e => {
                show(undefined)
                select(e.target.checked ? [...chosen, id] : chosen.filter(k => k !== id))
              }} />}
            {label}
          </label>
          <small>{id} · {rating ? 'First opinion · ' + rating : 'Not reviewed by model'}</small>
          {review?.support?.[id]?.focus && <small>Checked detail · {review.support[id].focus}</small>}
          {review?.excerpts[id] && <q>{review.excerpts[id]}</q>}
          {review?.support?.[id]?.reason && <p>{review.support[id].reason}</p>}
          {conflict && <p className="riskText">Conflicting evidence · Check both passages before deciding.</p>}
          <div className="actions">
            <button disabled={!proposal.trim()} onClick={() => act('scan', { criterion: id })}>
              Check for contradictions
            </button>
            <button disabled={!proposal.trim()} onClick={() => { edit(id); mark([]); show(undefined); input.current?.focus() }}>
              Compare passages
            </button>
            {data.reviewModel && <button disabled={!proposal.trim()}
              onClick={() => act('preview', { mode: 'challenge', ids: [id] })}>Preview independent check</button>}
          </div>
          {manual === id && <div className="reviewPair">
            <p>Highlight text in the proposal above, then choose its role. Repeat for the other passage.</p>
            {([0, 1] as const).map(n => <div key={n}>
              <button onClick={() => capture(n)}>{n ? 'Use selection as counterevidence' : 'Use selection as support'}</button>
              {ranges[n] && <q>{Array.from(proposal).slice(...ranges[n]!).join('')}</q>}
            </div>)}
            <button disabled={!ranges[0] || !ranges[1]} onClick={() => act('manual', { criterion: id, ranges })}>
              Record comparison
            </button>
          </div>}
          {review?.findings.map((row, index) => row.criterion !== id ? null :
            <div className="reviewPair" key={index}>
              <strong>{row.origin === 'model' ? 'Separate model request' : row.origin === 'local' ? 'Quantity check' : 'Your comparison'}</strong>
              {row.status === 'none' ? <span>No conflict found in this check. This does not establish correctness.</span> :
                <>
                  <q>{row.support.text}</q>
                  <q>{row.contrary.text}</q>
                  {review.decisions.filter(d => d.finding === index).map((d, i) =>
                    <p key={i}><strong>{d.verdict}</strong> · {d.reason}</p>)}
                  <Decision onDecide={(verdict, reason) => act('decide', { criterion: id, finding: index, verdict, reason })} />
                </>}
            </div>)}
        </article>
      })}
    </fieldset>
    {data.reviewModel && !preview && !busy && unfinished.length > 0 &&
      <button disabled={!proposal.trim() || !chosen.length}
        onClick={() => act('preview', { mode: 'critique', ids: chosen })}>
        {failed ? 'Retry unfinished checks' : checked ? 'Preview next requirements' : 'Preview review input'}
      </button>}
    {preview && <div className="reviewPair">
      <strong>{preview.context.mode === 'challenge' ? 'Look for counterevidence' : 'Review selected requirements'}</strong>
      {preview.context.mode === 'challenge' && <p>The same local model starts with a separate request. It receives no first opinion.</p>}
      <small>{preview.size.toLocaleString()} bytes of context · Cost unknown · No funds reserved</small>
      <pre>{JSON.stringify(preview.context, null, 2)}</pre>
      <button onClick={() => act('run')}>Send preview to reviewer</button>
      <button onClick={() => show(undefined)}>Discard preview</button>
    </div>}
    {busy && running.current && <button onClick={() => act('cancel', { attempt: running.current })}>Cancel review</button>}
    <ErrorBox error={error} />
    {review && !!review.attempts.length && <details>
      <summary>Review attempts ({review.attempts.length})</summary>
      {review.attempts.map((a, i) => <p key={a.id}>#{i+1} · {a.mode === 'challenge' ? 'Challenge' : 'Review'} · {a.ids.join(', ')} · {a.status === 'failed' ? 'Could not finish' : a.status} · {a.size} bytes</p>)}
    </details>}
    {review && (review.findings.length > 0 || review.attempts.length > 0) && <details>
      <summary>Keep a private record</summary>
      <label><input type="checkbox" checked={consent} onChange={e => allow(e.target.checked)} />
        Include requirement labels, exact passages, decisions and attempts in a private download</label>
      <button disabled={!consent || busy} onClick={() => act('export')}>Download private review</button>
    </details>}
    <p>For a recorded test, choose Flag a problem under Acceptance checks. Save your review before leaving.</p>
    <button className="link" onClick={() => go('Evidence', t.spec.id)}>Review recorded tests</button>
  </details>
}

function Decision({ onDecide }: { onDecide: (verdict: string, reason: string) => void }) {
  const [reason, write] = useState('')
  const [verdict, choose] = useState('undecided')
  return <details>
    <summary>Record your decision</summary>
    <Field name="Conflict decision"><select value={verdict} onChange={e => choose(e.target.value)}>
      <option value="undecided">Undecided</option>
      <option value="confirmed">Confirmed</option>
      <option value="refuted">Refuted</option>
    </select></Field>
    <Field name="Reason"><textarea value={reason} maxLength={1000} onChange={e => write(e.target.value)} /></Field>
    <button disabled={!reason.trim()} onClick={() => onDecide(verdict, reason)}>Add decision</button>
  </details>
}
