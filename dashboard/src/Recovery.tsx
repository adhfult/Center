import { Rows } from './WorkspaceTools'
import { useState } from 'react'
import { Archive, Download, RefreshCw, ShieldCheck, FolderOpen } from 'lucide-react'
import { api, ErrorBox, Field } from './core'
import './recovery.css'

type Health = {
  workspace: string
  demo: boolean
  healthy: boolean
  tasks: number | null
  size: number | null
  warnings: number | null
  copies: string[]
  issues: string[]
}
const statusLabels = {
  conflicting: 'Conflicting history',
  missing: 'Missing from workspace',
  funding: 'Funding changed',
  advanced: 'Advanced',
  unverified: 'More events · unverified',
  added: 'Only in workspace',
  unchanged: 'Unchanged',
}
type Difference = {
  name: string
  status: keyof typeof statusLabels
  financial?: boolean
  shared?: boolean
  before?: string
  after?: string
}
type Preview = { ledgerChanged: boolean; rows: Difference[] }

function RecoveryPreview({ preview, source }: { preview: Preview; source: 'Backup' | 'Checkpoint' }) {
  const { rows, ledgerChanged } = preview
  const changed = rows.filter((row) => row.status !== 'unchanged')
  const [filter, select] = useState(changed.length ? 'changes' : 'unchanged')
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row.status, (counts.get(row.status) ?? 0) + 1)
  const financial = changed.filter((r) => r.financial)
  const shown = filter === 'changes' ? changed : filter === 'balances' ? financial :
    rows.filter((row) => row.status === filter)
  return (
    <section className="recoveryPreview" aria-label={source + ' comparison'}>
      <h3>Review before switching workspaces</h3>
      {(ledgerChanged || financial.length > 0) && (
        <p className="difference">
          {ledgerChanged && 'Shared budget records changed. '}
          Check commitments against your own records before approving any costs.
        </p>
      )}
      {rows.length > 0 && (
        <>
          <Field name="Show tasks">
            <select value={filter} onChange={(e) => select(e.target.value)}>
              <option value="changes">All changes ({changed.length})</option>
              <option value="balances">Check balances ({financial.length})</option>
              {Object.entries(statusLabels).map(([key, label]) => (
                <option key={key} value={key}>{label} ({counts.get(key) || 0})</option>
              ))}
            </select>
          </Field>
          <small>
            {changed.length} changed · {rows.length - changed.length} unchanged · shared commitments first
          </small>
          {source === 'Checkpoint' && counts.has('unverified') && (
            <small>A checkpoint cannot confirm that earlier events are still intact.</small>
          )}
          {source === 'Backup' && counts.has('advanced') && (
            <small>Advanced means all saved events and original terms still match.</small>
          )}
          {!shown.length && <p>No tasks in this group.</p>}
          <Rows identity={filter} items={shown}>
            {(row) => (
              <article key={row.name}>
                <b>{row.name} · {statusLabels[row.status]}</b>
                {row.before && <small>{source} · {row.before}</small>}
                {row.after && <small>Workspace · {row.after}</small>}
              </article>
            )}
          </Rows>
        </>
      )}
      <small>Compare again after edits. Restoring creates a separate copy and never merges histories.</small>
    </section>
  )
}

type Result = {
  id: string
  path: string
  tasks: number
  size: number
  issues: string[]
  changes?: string[]
  preview?: Preview | null
}
type Action = 'backup' | 'verify' | 'restore'
const stamp = (id: string) => {
  const [day, clock] = id.split('T')
  return (
    day.slice(0, 4) +
    '-' +
    day.slice(4, 6) +
    '-' +
    day.slice(6, 8) +
    ' · ' +
    clock.slice(0, 2) +
    ':' +
    clock.slice(2, 4) +
    ':' +
    clock.slice(4, 6) +
    '.' +
    clock.slice(6, 12) +
    ' UTC · ' +
    id.slice(-8)
  )
}
const bytes = (n: number) =>
  n >= 1048576 ? (n / 1048576).toFixed(1) + ' MiB' : Math.ceil(n / 1024).toLocaleString() + ' KiB'
const taskCount = (n: number) => n + ' task' + (n === 1 ? '' : 's')

type Comparison = {
  previous: number
  current: number
  captured: string
  checked: string
  changes: string[]
  preview?: Preview
}

export function Recovery() {
  const [file, choose] = useState<File>()
  const [comparison, showComparison] = useState<Comparison>()
  const [health, setHealth] = useState<Health>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [id, select] = useState('')
  const [confirming, confirm] = useState<Action>()
  const [done, setDone] = useState<Result & { action: Action }>()
  const [verified, verifiedId] = useState('')
  async function run(action: 'status' | 'checkpoint' | 'compare' | Action) {
    if (busy) return
    setBusy(true)
    showComparison(undefined)
    setError('')
    setDone(undefined)
    confirm(undefined)
    verifiedId('')
    try {
      if (action === 'checkpoint') {
        const result = await api<{ checkpoint: string }>({ op: 'recovery', action })
        const link = document.createElement('a')
        const blob = new Blob([result.checkpoint], { type: 'application/json' })
        link.href = URL.createObjectURL(blob)
        link.download =
          'center-checkpoint-' + new Date().toISOString().replaceAll(':', '-') + '.json'
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 1000)
      } else if (action === 'compare') {
        if (!file || !file.size || file.size > 6 * 1024 * 1024)
          throw Error('Choose a Center checkpoint up to 6 MiB.')
        const checkpoint = await file.text()
        if (
          checkpoint.length !== file.size ||
          !/^[ -~]+$/.test(checkpoint) ||
          !checkpoint.startsWith('{"captured":"')
        )
          throw Error('Choose an original Center checkpoint from trusted storage.')
        showComparison(await api<Comparison>({ op: 'recovery', action, checkpoint }))
      } else if (action === 'status') {
        const report = await api<Health>({ op: 'recovery', action })
        setHealth(report)
        select(report.copies[0] || '')
      } else {
        const result = await api<Result>({
          op: 'recovery',
          action,
          ...(action !== 'backup' && { id }),
          ...(action === 'restore' && done?.issues.length && { inspection: true }),
          ...(action !== 'verify' && { confirm: true }),
        })
        if (action === 'backup') {
          setHealth((current) => current && { ...current, copies: [result.id, ...current.copies] })
          select(result.id)
        }
        if (action === 'verify') verifiedId(result.id)
        setDone({ ...result, action })
      }
    } catch (e) {
      if (action === 'status') setHealth(undefined)
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <details
      className="recoveryTools"
      onToggle={(e) => {
        if (!e.currentTarget.open) showComparison(undefined)
        else if (!busy) run('status')
      }}
    >
      <summary>Backups and recovery</summary>
      <div aria-busy={busy} className="recoveryBody">
        {health?.demo && (
          <p className="callout">
            This practice workspace and all its copies disappear when the demo stops.
          </p>
        )}
        {health && (
          <>
            <strong>
              {health.healthy
                ? health.tasks
                  ? 'Workspace checks passed'
                  : 'Workspace is empty'
                : 'Workspace needs review'}
            </strong>
            <code>{health.workspace}</code>
            {health.tasks !== null && health.size !== null && (
              <small>
                {taskCount(health.tasks)} · {bytes(health.size)} · {health.copies.length} local{' '}
                {health.copies.length === 1 ? 'copy' : 'copies'}
              </small>
            )}
            {health.healthy ? (
              <small>
                Includes tasks, shared budgets, skills, saved versions, plans, views, experiments,
                project facts and model choices. Copies contain private evidence in plain text.
              </small>
            ) : (
              <p>
                Pause approvals. Check workspace files and permissions, then verify a known backup.
                You can restore a separate copy below.
              </p>
            )}
            {health.issues.map((line, i) => (
              <p key={i} className="callout">
                {line}
              </p>
            ))}
            {health.size !== null && health.size >= 24 * 1024 * 1024 && (
              <p>Approaching the dashboard limit. Back up before adding more records.</p>
            )}
            {!!health.warnings && (
              <p>Older reservations to review in Approvals · {health.warnings}</p>
            )}
          </>
        )}
        <div className="actions">
          <button disabled={busy} onClick={() => run('status')}>
            <RefreshCw />
            Check workspace
          </button>
          <button
            disabled={busy || !health || (!health.healthy && !health.issues.length)}
            onClick={() => confirm('backup')}
          >
            <Archive />
            Create backup
          </button>
        </div>
        {health &&
          (health.copies.length ? (
            <>
              <Field name="Local backup">
                <select
                  aria-label="Local backup"
                  value={id}
                  disabled={busy}
                  onChange={(e) => {
                    select(e.target.value)
                    confirm(undefined)
                    setDone(undefined)
                    verifiedId('')
                    setError('')
                  }}
                >
                  {health.copies.map((name) => (
                    <option value={name} key={name}>
                      {stamp(name)}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="actions">
                <button disabled={busy || !id} onClick={() => run('verify')}>
                  <ShieldCheck />
                  Verify backup
                </button>
                <button
                  disabled={busy || !id || id !== verified}
                  onClick={() => confirm('restore')}
                >
                  <FolderOpen />
                  Restore a copy
                </button>
              </div>
              {id !== verified && done?.action !== 'restore' && (
                <small>Verify the files and replay the records before restoring.</small>
              )}
            </>
          ) : (
            <small>
              Create your first copy here. Keep another complete copy on a separate trusted device.
            </small>
          ))}
        {confirming && (
          <div className="callout">
            <p>
              {confirming === 'backup'
                ? 'Save the entire current workspace in a new private directory on this device?'
                : 'Restore ' +
                  stamp(id) +
                  ' to a new directory? The active workspace stays unchanged.'}
            </p>
            {((confirming === 'restore' && !!done?.issues.length) ||
              (confirming === 'backup' && !health?.healthy)) && (
              <strong>Incomplete workspace. Use this copy only for inspection.</strong>
            )}
            <div className="actions">
              <button onClick={() => confirm(undefined)}>Go back</button>
              <button className="primary" onClick={() => run(confirming)}>
                {confirming === 'backup' ? 'Confirm backup' : 'Confirm restore'}
              </button>
            </div>
          </div>
        )}
        {busy && <small role="status">Checking workspace files…</small>}
        {!busy && done && (
          <div className="recoveryResult" role="status">
            <strong>
              {done.action === 'backup'
                ? 'Backup created'
                : done.action === 'verify'
                  ? done.issues.length
                    ? 'File integrity verified'
                    : 'Files and history verified'
                  : 'Copy restored'}
            </strong>
            <small>
              {taskCount(done.tasks)} · {bytes(done.size)}
            </small>
            {done.issues.length ? (
              <strong>Incomplete workspace · inspection only</strong>
            ) : (
              <small>
                All known task references are present. Confirm recency against a trusted record.
              </small>
            )}
            {done.issues.map((issue, i) => (
              <p key={i}>{issue}</p>
            ))}
            {done.preview && <RecoveryPreview preview={done.preview} source="Backup" />}
            {done.changes && (
              <details open={!!done.changes.length}>
                <summary>Compare with active workspace · {done.changes.length} differences</summary>
                <small>
                  Task histories, shared budgets and dashboard files at verification time
                </small>
                <Rows items={done.changes}>{(line) => <p key={line}>{line}</p>}</Rows>
              </details>
            )}
            <code>{done.path}</code>
            <small>
              {done.action === 'restore'
                ? 'Open this directory as a separate workspace with --store. Compare the tasks and balances before approving work.'
                : 'Copy this entire folder, including hidden files, to private storage on another device. Preserve its folder name.'}
            </small>
          </div>
        )}
        <section className="checkpoint">
          <strong>Independent checkpoint</strong>
          <small>
            Save task IDs, revisions, balances and fingerprints separately on a trusted device. Keep
            the latest file private. It cannot restore a backup or verify its own origin.
          </small>
          <div className="actions">
            <button disabled={busy} onClick={() => run('checkpoint')}>
              <Download />
              Download checkpoint
            </button>
          </div>
          <label>
            Trusted checkpoint · JSON
            <input
              type="file"
              accept=".json,application/json"
              disabled={busy}
              onChange={(event) => {
                showComparison(undefined)
                setError('')
                choose(event.target.files?.[0])
              }}
            />
          </label>
          <div className="actions">
            <button disabled={busy || !file} onClick={() => run('compare')}>
              Compare checkpoint
            </button>
          </div>
          <small>
            Compare with the open workspace. For a restored copy, launch it separately first.
            Dashboard settings and activity after the checkpoint are outside its coverage.
          </small>
          <div role="status" aria-atomic="true">
            {comparison && (
              <strong className={comparison.changes.length ? 'difference' : ''}>
                {comparison.changes.length
                  ? 'Differences found (' +
                    comparison.changes.length +
                    ') · pause approvals and reconcile charges'
                  : 'Task records and funding matched at comparison time'}
              </strong>
            )}
          </div>
          {comparison && (
            <div className="checkpointReport">
              <small>
                Checkpoint · {comparison.captured} · {taskCount(comparison.previous)}
              </small>
              <small>
                Workspace · {comparison.checked} · {taskCount(comparison.current)}
              </small>
              {comparison.preview && (
                <RecoveryPreview preview={comparison.preview} source="Checkpoint" />
              )}
              <Rows items={comparison.changes}>{(change) => <p key={change}>{change}</p>}</Rows>
              <small>
                Check later charges against independent records. Compare again after any edits.
              </small>
            </div>
          )}
        </section>
        <ErrorBox error={error} />
      </div>
    </details>
  )
}
