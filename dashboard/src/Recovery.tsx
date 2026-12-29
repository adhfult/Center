import { useState } from 'react'
import { Archive, RefreshCw, ShieldCheck, FolderOpen } from 'lucide-react'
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
type Result = {
  id: string
  path: string
  tasks: number
  size: number
  issues: string[]
  changes?: string[]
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

export function Recovery() {
  const [health, setHealth] = useState<Health>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [id, select] = useState('')
  const [confirming, confirm] = useState<Action>()
  const [done, setDone] = useState<Result & { action: Action }>()
  const [verified, verifiedId] = useState('')
  async function run(action: 'status' | Action) {
    if (busy) return
    setBusy(true)
    setError('')
    setDone(undefined)
    confirm(undefined)
    verifiedId('')
    try {
      if (action === 'status') {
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
        if (e.currentTarget.open && !health && !busy) run('status')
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
            {done.changes && (
              <details open={!!done.changes.length}>
                <summary>Compare with active workspace · {done.changes.length} differences</summary>
                <small>
                  Task histories, shared budgets and dashboard files at verification time
                </small>
                {done.changes.map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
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
        <ErrorBox error={error} />
      </div>
    </details>
  )
}
