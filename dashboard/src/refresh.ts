import type { Workspace } from './core'

export type Snapshot = Workspace & { snapshotId: string }
type Changes = Snapshot & { deltaFrom: string; taskOrder: string[] }

// The order is also the complete membership list, including after deletions.
// Do not partially mutate a previous snapshot if a response cannot be applied.
export function assemble(previous: Snapshot | undefined, reply: Snapshot | Changes): Snapshot {
  if (!('deltaFrom' in reply)) return reply
  const { deltaFrom, taskOrder, ...next } = reply
  if (!previous || !deltaFrom || previous.snapshotId !== deltaFrom || next.snapshotId === deltaFrom ||
      taskOrder.length !== next.usage.tasks || new Set(taskOrder).size !== taskOrder.length)
    throw new Error('Workspace changed. Refresh to reload all tasks.')
  const tasks = new Map(previous.tasks.map(t => [t.spec.id, t]))
  const changes = new Map(next.tasks.map(t => [t.spec.id, t]))
  if (changes.size !== next.tasks.length) throw new Error('Duplicate task in refresh.')
  next.tasks = taskOrder.map(id => {
    const row = changes.get(id) ?? tasks.get(id)
    if (!row) throw new Error('Missing task in refresh.')
    changes.delete(id)
    return row
  })
  if (changes.size) throw new Error('Unexpected task in refresh.')
  return next
}
