import { CostAttribution } from "./CostAttribution"
import { useEffect, useRef, useState } from 'react'
import { Download, ArrowRight } from 'lucide-react'
import { zipSync, strToU8 } from 'fflate'
import {
  countLabel,
  useCenter,
  Task,
  Field,
  title,
  Status,
  api,
  money,
  ErrorBox,
  TaskSelect,
} from './core'

import { Coverage, SupportReview } from './Evidence'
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
    tag = [t.spec.id, t.history.length, t.available, t.funding, since, profile, retry].join('/')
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
      funding: t.funding,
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
      <CostAttribution t={t} privateMode={privateMode} />
      <section className="panel packet">
        <div className="panelHead">
          <strong>Evidence and cost checks</strong>
          <Status value={t.verify.readiness} />
        </div>
        <p className="inset">
          <Coverage t={t} />
          <small>
            {' '}
            · {t.verify.shipment === 'unreported' ? 'No outcome yet' : t.verify.shipment} ·{' '}
            {t.work.unavailable
              ? 'Plan unavailable'
              : countLabel(t.work.waiting.length, 'dependency', 'dependencies') +
                ' waiting · ' +
                countLabel(t.work.incomplete, 'open subtask')}
          </small>
        </p>
        <SupportReview t={t} />
        {contents && +since > 0 && (
          <div className="proof-review">
            <strong>
              Changes since #{since} · {countLabel(t.history.length - +since, 'new record')}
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
