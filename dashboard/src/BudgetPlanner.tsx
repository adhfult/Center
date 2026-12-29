import { useState } from 'react'
import { api, cents, ErrorBox, Field, money, sum, useCenter } from './core'
import { lookup } from './Planning'

export function BudgetPlanner() {
  const { data, taskName, refresh, notice } = useCenter()
  const [name, setName] = useState('')
  const [limit, setLimit] = useState('')
  const [members, choose] = useState<string[]>([])
  const [review, confirm] = useState(false)
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const enrolled = new Set(data.groups.flatMap((g) => g.members))
  const eligible = data.tasks.filter((t) => t.version === 2 && !enrolled.has(t.spec.id))
  const tasks = eligible.filter((t) => members.includes(t.spec.id))
  const spent = sum(tasks.map((t) => t.spent))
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
      if (!review) {
        confirm(true)
        return
      }
      setBusy(true)
      await api({ op: 'envelope', name, cap, members, confirm: true })
      setName('')
      setLimit('')
      choose([])
      confirm(false)
      await refresh()
      notice('Shared budget created')
    } catch (e) {
      fail((e as Error).message)
      confirm(false)
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="panel budget-detail">
      <summary>Estimates and shared budgets</summary>
      <h3>Planned and actual costs</h3>
      {!estimated.length && (
        <p>Add an estimated cost in a task’s project plan to compare it with actual spending.</p>
      )}
      {estimated.map((t) => {
        const estimate = BigInt(lookup(data.planning.plan, t.spec.id)!.estimate)
        const diff = estimate - BigInt(t.spent)
        return (
          <p key={t.spec.id}>
            <strong>{taskName(t)}</strong>
            <br />
            {money(estimate)} estimated · {money(t.spent)} spent · {money(diff < 0n ? -diff : diff)}{' '}
            {diff < 0n ? 'over' : 'under'} estimate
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
              {taskName(t)} · {money(t.spec.budget_cents)} cap
            </label>
          ))}
          <small>
            {money(spent)} spent · {money(held)} reserved across {tasks.length} selected tasks
          </small>
          <div className="actions">
            {review && (
              <button disabled={busy} onClick={() => confirm(false)}>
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
