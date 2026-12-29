import { ReactNode, useMemo, useState } from 'react'
import { ArrowUp, ArrowDown, ChevronLeft, ChevronRight, Clock3, X } from 'lucide-react'
import { Task, useCenter, describe, date, kind, recordName } from './core'
import './tools.css'

// Window whole rows so variable height text, zoom and keyboard focus stay usable.
export function useWindow(count: number, key: string, size = 24) {
  const [pos, set] = useState({ key, page: 0 })
  const last = Math.max(0, Math.ceil(count / size) - 1)
  const page = pos.key === key ? Math.min(pos.page, last) : 0
  const first = page * size
  const move = (page: number) => set({ page, key })
  const controls = last > 0 && (
    <div className="pageTools">
      <button aria-label="Previous page" disabled={!page} onClick={() => move(page - 1)}>
        <ChevronLeft />
      </button>
      <span role="status">
        {first + 1}–{Math.min(count, first + size)} of {count}
      </span>
      <button aria-label="Next page" disabled={page === last} onClick={() => move(page + 1)}>
        <ChevronRight />
      </button>
      <select aria-label="Go to page" value={page} onChange={(e) => move(Number(e.target.value))}>
        {Array.from({ length: last + 1 }, (_, n) => (
          <option key={n} value={n}>
            Page {n + 1}
          </option>
        ))}
      </select>
    </div>
  )
  return { controls, slice: <T,>(items: T[]) => items.slice(first, first + size) }
}
export function Rows<T>({
  items,
  children,
  identity = '',
}: {
  items: T[]
  children: (item: T) => ReactNode
  identity?: string
}) {
  const window = useWindow(items.length, identity)
  return (
    <>
      {window.controls}
      {window.slice(items).map(children)}
    </>
  )
}
const sections = [
  'Decisions and costs',
  'Deadlines and evidence',
  'Work at risk',
  'Recent outcomes',
]
const defaults = sections.map((_, id) => ({ id, visible: true }))
const pref = 'center-today-layout-1'
function layout(): typeof defaults {
  try {
    const rows = JSON.parse(localStorage.getItem(pref) || 'null')
    if (
      Array.isArray(rows) &&
      rows.length === sections.length &&
      defaults.every(({ id }) => rows.some((r) => r?.id === id && typeof r.visible === 'boolean'))
    )
      return rows
  } catch {}
  return defaults
}
export function TodayLayout({ children }: { children: ReactNode[] }) {
  const [rows, set] = useState(layout)
  const [temporary, temporaryOnly] = useState(false)
  function change(i: number, delta: number) {
    const next = rows.slice()
    if (delta) [next[i + delta], next[i]] = [next[i], next[i + delta]]
    else next[i] = { ...next[i], visible: !next[i].visible }
    set(next)
    try {
      localStorage.setItem(pref, JSON.stringify(next))
    } catch {
      temporaryOnly(true)
    }
  }
  return (
    <>
      <details className="customize">
        <summary>Customize Today</summary>
        <small>
          {temporary ? 'Changes last until reload.' : 'Saved in this browser.'} The next decision
          always stays visible.
        </small>
        {rows.map(({ id, visible }, i) => (
          <div key={id} className="between">
            <label>
              <input type="checkbox" checked={visible} onChange={() => change(i, 0)} />{' '}
              {sections[id]}
            </label>
            <div className="actions">
              <button
                className="icon"
                aria-label={'Move ' + sections[id] + ' up'}
                disabled={!i}
                onClick={() => change(i, -1)}
              >
                <ArrowUp />
              </button>
              <button
                className="icon"
                aria-label={'Move ' + sections[id] + ' down'}
                disabled={i === rows.length - 1}
                onClick={() => change(i, 1)}
              >
                <ArrowDown />
              </button>
            </div>
          </div>
        ))}
      </details>
      <div className="workGrid">
        {rows
          .filter((r) => r.visible)
          .map((r) => (
            <div className="todayCell" key={r.id}>
              {children[r.id]}
            </div>
          ))}
      </div>
    </>
  )
}
export function Inspector({ dismiss }: { dismiss: () => void }) {
  const { data, taskName, open, selected } = useCenter()
  const [id, pin] = useState(selected)
  const options = useMemo(
    () =>
      data.tasks.map((t) => (
        <option key={t.spec.id} value={t.spec.id}>
          {taskName(t)}
        </option>
      )),
    [data.tasks, taskName],
  )
  const t = data.tasks.find((x) => x.spec.id === id)
  return (
    <section className="inspector panel workStack" aria-label="Activity inspector">
      <div className="between">
        <h2>
          <Clock3 /> Activity
        </h2>
        <button className="icon" aria-label="Close activity" onClick={dismiss}>
          <X />
        </button>
      </div>
      <select aria-label="Follow task" value={id} onChange={(e) => pin(e.target.value)}>
        {!t && <option value={id}>Choose a task</option>}
        {options}
      </select>
      {t && (
        <>
          <small>Latest 12 records · {t.spec.id}</small>
          {!t.history.length && <p>No records yet.</p>}
          {t.history
            .slice(-12)
            .reverse()
            .map(({ action, unix_seconds }, i) => (
              <button
                className="plain"
                key={i}
                onClick={() =>
                  open({ kind: 'record', task: t, action: String(t.history.length - i) })
                }
              >
                <small>
                  #{t.history.length - i} · {date(unix_seconds)}
                </small>
                {action.op === 'omitted'
                  ? 'View record'
                  : recordName(kind(action)) + ' · ' + describe(action)}
              </button>
            ))}
          <button onClick={() => open({ kind: 'task', task: t })}>Full task history</button>
        </>
      )}
    </section>
  )
}
export function CriticalPath({ group, all }: { group: Task[]; all: Map<string, Task> }) {
  const { open } = useCenter()
  if (!group.some(t => t.work.waiting.length)) return null
  // Work.waiting comes from the validated dependency graph, including cross-project prerequisites.
  const depth = new Map<string, number>()
  const previous = new Map<string, string>()
  // Expand iteratively so an imported long dependency chain cannot exhaust the JS stack.
  function visit(start: string): number {
    if (depth.has(start)) return depth.get(start)!
    const stack = [start]
    while (stack.length) {
      const id = stack.pop()!
      const task = all.get(id)
      if (!task || task.work.complete) {
        depth.set(id, 0)
        continue
      }
      if (!depth.has(id)) {
        depth.set(id, 0)
        stack.push(id)
        for (const parent of task.work.waiting) if (!depth.has(parent)) stack.push(parent)
        continue
      }
      if (depth.get(id)) continue
      let longest = 0
      for (const parent of task.work.waiting) {
        const n = depth.get(parent) || 0
        if (n > longest) {
          previous.set(id, parent)
          longest = n
        }
      }
      depth.set(id, longest + 1)
    }
    return depth.get(start)!
  }
  let end: string | undefined,
    length = 1
  for (const t of group) {
    const n = visit(t.spec.id)
    if (n > length) {
      length = n
      end = t.spec.id
    }
  }
  const chain: Task[] = []
  while (end && chain.length < all.size) {
    chain.push(all.get(end)!)
    end = previous.get(end)
  }
  return chain.length ? (
    <details className="path">
      <summary>Longest unfinished path · {length} tasks</summary>
      <small>Dependency order, including work in other projects. No duration estimates.</small>
      <Rows items={chain.reverse()}>
        {(t) => (
          <button className="link" key={t.spec.id} onClick={() => open({ kind: 'task', task: t })}>
            {t.spec.id} · {t.spec.goal}
          </button>
        )}
      </Rows>
    </details>
  ) : null
}
