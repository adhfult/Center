import { ProjectForecast } from './Insight'
import { actual, pool } from './core'
import { useState } from 'react'
import { api, cents, ErrorBox, Field, money, sum, useCenter } from './core'
import { lookup } from './Planning'

export function BudgetPlanner({ expanded = false }: { expanded?: boolean }) {
  const { data, taskName, refresh, notice, open } = useCenter()
  const [name, setName] = useState('')
  const [limit, setLimit] = useState('')
  const [members, choose] = useState<string[]>([])
  const [snapshot, freeze] = useState('')
  const review = !!snapshot
  const [prior, remember] = useState('')
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const enrolled = new Set(data.groups.flatMap((g) => g.members))
  const eligible = data.tasks.filter(
    (t) => t.version === 2 && !Number(t.verify.incidents) && !enrolled.has(t.spec.id),
  )
  const tasks = eligible.filter((t) => members.includes(t.spec.id))
  const spent = sum(tasks.map((t) => actual(t)))
  const held = sum(tasks.map((t) => t.held))
  const estimated = data.tasks.filter((t) => lookup(data.planning.plan, t.spec.id)?.estimate)
  async function submit() {
    fail('')
    try {
      const cap = cents(limit)
      if (!name.match(/^[a-zA-Z0-9_-]{1,64}$/))
        throw Error('Give your budget a short name using letters, numbers, underscores or hyphens.')
      if (!tasks.length || members.length !== tasks.length)
        throw Error('Choose one or more eligible tasks.')
      if (BigInt(cap) < spent + held)
        throw Error('The shared limit must cover existing spending and reservations.')
      const reviewed = tasks.map((t) => ({
        id: t.spec.id,
        revision: t.history.length,
        held: t.held,
        spent: actual(t).toString(),
        cap: t.spec.budget_cents,
      }))
      if (!review) {
        freeze(JSON.stringify(reviewed))
        return
      }
      setBusy(true)
      if (JSON.stringify(reviewed) !== snapshot)
        throw Error('The selected tasks changed. Review their balances again.')
      await api({ op: 'envelope', name, cap, members: reviewed, confirm: true })
      setName('')
      setLimit('')
      choose([])
      freeze('')
      await refresh()
      remember('')
      notice('Shared budget created')
    } catch (e) {
      fail((e as Error).message)
      if (review) {
        remember(snapshot)
        await refresh()
      }
      freeze('')
    } finally {
      setBusy(false)
    }
  }
  return (
    <details open={expanded} className="panel budget-detail">
      <summary>Estimates and shared budgets</summary>
      {expanded &&
        data.groups.map((g) => {
          const entries = data.tasks.filter((t) => g.members.includes(t.spec.id))
          const { free, losses, room, frozen } = pool(entries, g.cap)
          return (
            <section key={g.name}>
              <h3>
                {g.name} · {money(g.cap)} shared
              </h3>
              <p>
                {data.inbox.incomplete
                  ? 'Check workspace before proceeding'
                  : frozen
                    ? 'New paid work paused for a cost review'
                    : money(free) + ' available'}{' '}
                · {g.members.join(', ')}
                {losses > 0n && ' · ' + money(losses) + ' net excess'}
                {room < 0n &&
                  ' · ' +
                    money(-room) +
                    (frozen ? ' provisional deficit' : ' over the shared limit')}
              </p>
              <details>
                <summary>Member history and balances</summary>
                {entries.map((t) => (
                  <div key={t.spec.id}>
                    <button className="link" onClick={() => open({ kind: 'task', task: t })}>
                      {t.spec.id} · revision {t.history.length} · {money(actual(t))} spent ·{' '}
                      {money(t.held)} held
                    </button>
                    {t.history.map(({ action: a, verdict }, i) => {
                      if (
                        a.op === 'request' ||
                        a.op === 'approve' ||
                        a.op === 'reject' ||
                        a.op === 'settle' ||
                        (a.op === 'record' &&
                          ['incident', 'refund', 'resolve', 'loss'].includes(a.kind))
                      ) {
                        const amount =
                          a.op === 'request'
                            ? a.ceiling_cents
                            : a.op === 'settle'
                              ? a.actual_cents
                              : a.op === 'record'
                                ? a.args[1]
                                : undefined
                        return (
                          <p key={i}>
                            #{i + 1} · {a.kind || a.op} {verdict} {amount && money(amount)}
                          </p>
                        )
                      }
                      return null
                    })}
                  </div>
                ))}
              </details>
            </section>
          )
        })}
      <h3>Planned and actual costs</h3>
      {expanded && <ProjectForecast />}
      {!estimated.length && (
        <p>Add an estimated cost in a task’s project plan to compare it with actual spending.</p>
      )}
      {estimated.map((t) => {
        const estimate = BigInt(lookup(data.planning.plan, t.spec.id)!.estimate)
        const diff = estimate - BigInt(actual(t))
        return (
          <p key={t.spec.id}>
            <strong>{taskName(t)}</strong>
            <br />
            {money(estimate)} estimated · {money(actual(t))} spent ·{' '}
            {money(diff < 0n ? -diff : diff)} {diff < 0n ? 'over' : 'under'} estimate
          </p>
        )
      })}
      <h3>Share a limit</h3>
      <p>
        Each task keeps its own cap. Spending or reserving funds on any member reduces what is
        available to the rest. Membership and the shared limit are permanent.
      </p>
      {data.inbox.incomplete ? (
        <ErrorBox error="Restore unreadable tasks before making a shared budget." />
      ) : !eligible.length ? (
        <p>No eligible tasks. New tasks can join one shared budget each.</p>
      ) : (
        <div className="guideBody">
          <div className="two">
            <Field name="Budget name">
              <input disabled={review} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field name="Shared limit ($)">
              <input
                disabled={review}
                inputMode="decimal"
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
              />
            </Field>
          </div>
          {prior && (
            <div className="callout">
              <strong>Previously reviewed</strong>
              {(
                JSON.parse(prior) as {
                  id: string
                  revision: number
                  spent: string
                  held: string
                  cap: string
                }[]
              ).map((x) => (
                <p key={x.id}>
                  {x.id} · revision {x.revision} · {money(x.cap)} cap · {money(x.spent)} spent ·{' '}
                  {money(x.held)} reserved
                </p>
              ))}
              <small>Check the current values below before confirming again.</small>
            </div>
          )}
          {(review ? tasks : eligible).map((t) => (
            <label key={t.spec.id} className="guideStep">
              <input
                type="checkbox"
                disabled={review}
                checked={members.includes(t.spec.id)}
                onChange={() =>
                  choose(
                    members.includes(t.spec.id)
                      ? members.filter((id) => id !== t.spec.id)
                      : [...members, t.spec.id],
                  )
                }
              />
              {taskName(t)} · {t.spec.id} · {money(t.spec.budget_cents)} cap · {money(actual(t))}{' '}
              spent · {money(t.held)} reserved · revision {t.history.length}
            </label>
          ))}
          <small>
            {money(spent)} spent · {money(held)} reserved across {tasks.length} selected tasks
          </small>
          <div className="actions">
            {review && (
              <button disabled={busy} onClick={() => freeze('')}>
                Change selection
              </button>
            )}
            <button disabled={busy} onClick={submit}>
              {review ? 'Confirm shared budget' : 'Review shared budget'}
            </button>
          </div>
          <ErrorBox error={error} />
        </div>
      )}
    </details>
  )
}
