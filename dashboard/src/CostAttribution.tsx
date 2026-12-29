import { useMemo, useState } from 'react'
import { countLabel, money, roleNames, type Task, useCenter } from './core'
import { attribution, sharedCosts, stages, type Stage } from './costs'
import { lookup } from './Planning'
import { Rows } from './WorkspaceTools'
import './CostAttribution.css'

export function CostAttribution({ t, privateMode }: { t: Task; privateMode: boolean }) {
  const [expanded, toggle] = useState(false)
  return (
    <details className="panel costBreakdown" onToggle={e => toggle(e.currentTarget.open)}>
      <summary>Cost breakdown · {money(BigInt(t.spent) + BigInt(t.loss))} recorded</summary>
      {expanded && <Breakdown key={t.funding} t={t} privateMode={privateMode} />}
    </details>
  )
}

function Breakdown({ t, privateMode }: { t: Task; privateMode: boolean }) {
  const { data } = useCenter()
  const [labels, setLabels] = useState(new Map<number, Stage>())
  const { rows, direct, groups, totals, reconciled } = useMemo(() => attribution(t, labels), [t, labels])
  const shared = useMemo(() => sharedCosts(data, t), [data, t])
  const estimate = lookup(data.planning.plan, t.spec.id)?.estimate
  if (data.inbox.incomplete || !reconciled || shared?.reconciled === false)
    return <p role="alert">The costs do not reconcile. Refresh and check the workspace.</p>
  return (
    <div className="costBody">
      <p>Whole task, including earlier records. This breakdown stays outside the ZIP.</p>
      <div className="costStats">
        <span>Settled<strong>{money(totals.settled)}</strong></span>
        <span>Net excess<strong>{money(totals.loss)}</strong></span>
        <span>Held<strong>{money(totals.held)}</strong></span>
        <span>Plan estimate<strong>{estimate ? money(estimate) : 'Unknown'}</strong></span>
      </div>
      {totals.credits > 0n && <p>{money(totals.credits)} in credits already deducted.</p>}
      {totals.disputedExcess > 0n && (
        <p className="riskText">{money(totals.disputedExcess)} above held funds is in dispute.</p>
      )}
      {totals.unsettled + totals.pending > 0 && (
        <p>
          Final cost unknown for {countLabel(totals.unsettled + totals.pending, 'request')}.
          {' '}{totals.pending} awaiting approval, {totals.unsettled} awaiting settlement.
        </p>
      )}
      <small>
        Additional direct costs outside the task budget ·{' '}
        {direct === undefined ? 'Not reported' : money(direct) + ' at the latest checkpoint'}
      </small>
      {shared && (
        <div className="costSummary">
          <strong>Shared limit · {money(shared.cap)}</strong>
          <p>
            All members · {money(shared.totals.settled + shared.totals.loss)} recorded,{' '}
            {money(shared.totals.held)} held.{' '}
            {shared.frozen
              ? 'Paid work paused while a charge is in dispute.'
              : shared.remaining < 0n
                ? money(-shared.remaining) + ' over the shared limit.'
                : money(shared.remaining) + ' left under the shared limit. Individual limits still apply.'}
          </p>
        </div>
      )}
      {rows.length ? (
        <>
          <h3>Group requests by purpose</h3>
          <p>
            Assign purposes here for this review. Labels clear when you close the breakdown or
            the task or its funding changes. Routes indicate intent only.
          </p>
          <div className="costSummary" aria-live="polite" aria-atomic="true">
            {[...groups].map(([name, group]) =>
              rows.some(row => (labels.get(row.id) ?? 'Unattributed') === name) && (
                <p key={name}>
                  <strong>{name}</strong> · {money(group.settled + group.loss)} recorded
                  {group.held > 0n && ' · ' + money(group.held) + ' held'}
                  {group.pending > 0 && ' · ' + group.pending + ' pending'}
                </p>
              ),
            )}
          </div>
          <Rows items={rows}>
            {row => (
              <div key={row.id} className="costRequest">
                <div>
                  <strong>Request #{row.id} · {roleNames[row.role]}</strong>
                  {privateMode && <small>{t.spec.routes[row.role]}</small>}
                  <p>
                    {row.pending ? money(row.ceiling) + ' requested, no hold'
                      : row.gross !== undefined ? money(row.gross - row.credits) + ' recorded'
                        : row.held ? money(row.held) + ' held, final cost unknown'
                          : 'No spend authorized'}
                    {row.credits > 0n && ' · ' + money(row.credits) + ' credited'}
                    {row.reported !== undefined && ' · ' + money(row.reported) + ' disputed charge'}
                  </p>
                </div>
                <select
                  aria-label={'Purpose of request #' + row.id}
                  value={labels.get(row.id) ?? 'Unattributed'}
                  onChange={e => setLabels(new Map(labels).set(row.id, e.target.value as Stage))}
                >
                  {stages.map(stage => <option key={stage}>{stage}</option>)}
                </select>
              </div>
            )}
          </Rows>
        </>
      ) : <p>No approved or pending requests.</p>}
    </div>
  )
}
