import type { Routes, Task, Workspace } from './core'

export const stages = ['Unattributed', 'Drafting', 'Review', 'Correction', 'Handoff'] as const
export type Stage = (typeof stages)[number]
type RequestCost = {
  id: number
  role: keyof Routes
  ceiling: bigint
  pending: boolean
  held: bigint
  gross?: bigint
  reported?: bigint
  credits: bigint
}
type Totals = {
  settled: bigint
  loss: bigint
  credits: bigint
  held: bigint
  disputedExcess: bigint
  pending: number
  unsettled: number
}
function empty(): Totals {
  return { settled: 0n, loss: 0n, credits: 0n, held: 0n, disputedExcess: 0n, pending: 0, unsettled: 0 }
}

// Use request numbers from the redacted native projection. Never load evidence,
// targets, operator notes, receipts or provider data to assign a purpose.
export function requestCosts(t: Task) {
  const requests = new Map<number, RequestCost>()
  let direct: bigint | undefined
  t.history.forEach(({ action: a, verdict }, i) => {
    if (a.op === 'request' && (verdict === 'pending' || verdict === 'allowed')) {
      const ceiling = BigInt(a.ceiling_cents)
      requests.set(i + 1, {
        id: i + 1, role: a.role, ceiling, pending: verdict === 'pending',
        held: verdict === 'allowed' ? ceiling : 0n, credits: 0n,
      })
    } else if (a.op === 'approve' || a.op === 'reject') {
      const row = requests.get(a.id)
      if (row && verdict === 'allowed') {
        row.pending = false
        row.held = row.ceiling
      } else requests.delete(a.id)
    } else if (a.op === 'settle') {
      const row = requests.get(a.id)!
      row.held = 0n
      row.gross = BigInt(a.actual_cents)
    } else if (a.op === 'outcome') {
      direct = undefined
    } else if (a.op === 'record') {
      const [request, amount] = a.args
      if (a.kind === 'observe') direct = BigInt(a.args[2])
      if (a.kind === 'expire' || a.kind === 'supersede') requests.delete(Number(request))
      const row = requests.get(Number(request))
      if (!row) return
      if (a.kind === 'incident') row.reported = BigInt(amount)
      if (a.kind === 'resolve' || a.kind === 'loss') {
        row.held = 0n
        row.gross = BigInt(amount)
        row.reported = undefined
      }
      if (a.kind === 'refund') row.credits += BigInt(amount)
    }
  })
  return { rows: [...requests.values()], direct }
}

function add(total: Totals, row: RequestCost) {
  if (row.pending) total.pending++
  if (row.held) total.unsettled++
  total.held += row.held
  if (row.reported !== undefined) total.disputedExcess += row.reported - row.held
  if (row.gross !== undefined) {
    // A credit first cancels external loss, then authorized spend.
    const net = row.gross - row.credits
    total.settled += net > row.ceiling ? row.ceiling : net
    if (net > row.ceiling) total.loss += net - row.ceiling
    total.credits += row.credits
  }
}

export function attribution(t: Task, labels: ReadonlyMap<number, Stage> = new Map()) {
  const { rows, direct } = requestCosts(t)
  const groups = new Map(stages.map(stage => [stage, empty()]))
  const totals = empty()
  for (const row of rows) {
    add(groups.get(labels.get(row.id) ?? 'Unattributed')!, row)
    add(totals, row)
  }
  const reconciled = totals.settled === BigInt(t.spent) && totals.loss === BigInt(t.loss) &&
    totals.held === BigInt(t.held) && totals.pending === Number(t.verify.approvals) &&
    totals.unsettled === Number(t.verify.holds) &&
    rows.filter(row => row.reported !== undefined).length === Number(t.verify.incidents)
  return { rows, direct, groups, totals, reconciled }
}

export function sharedCosts(data: Workspace, t: Task) {
  const group = data.groups.find(g => g.members.includes(t.spec.id))
  if (!group) return
  const ids = new Set(group.members)
  const members = data.tasks.filter(task => ids.has(task.spec.id))
  const totals = empty()
  let reconciled = members.length === ids.size && ids.size === group.members.length
  for (const member of members) {
    const summary = attribution(member)
    if (!summary.reconciled) reconciled = false
    for (const row of summary.rows) add(totals, row)
  }
  const cap = BigInt(group.cap)
  const frozen = totals.disputedExcess > 0n
  const remaining = cap - totals.settled - totals.loss - totals.held
  const free = frozen || remaining < 0n ? 0n : remaining
  for (const member of members) {
    const room = BigInt(member.spec.budget_cents) - BigInt(member.spent) -
      BigInt(member.loss) - BigInt(member.held)
    const available = room < 0n ? 0n : room < free ? room : free
    if (available !== BigInt(member.available)) reconciled = false
  }
  return { cap, totals, frozen, reconciled, remaining }
}
