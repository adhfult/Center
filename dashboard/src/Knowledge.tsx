import { useEffect, useState } from 'react'
import { api, ErrorBox, Field, useCenter } from './core'

type Fact = {
  id: number
  project: string
  fact: string
  source: string
  quote: string
  task: string
  event: number
  created: string
  verified: string
  replaces: number
  superseded: boolean
  support: 'current' | 'review' | 'missing' | 'reference' | 'unlinked'
}
const recheck = (f: Fact) => f.support === 'review' || f.support === 'missing'
type Book = { revision: number; facts: Fact[] }
export function Knowledge({ clock }: { clock: number }) {
  const { data, taskName, go, notice, open } = useCenter()
  const [book, set] = useState<Book>()
  const [query, search] = useState('')
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [edit, choose] = useState<Fact | null>()
  const [action, ask] = useState<{ fact: Fact; type: 'remove' | 'verify' }>()
  const [link, select] = useState('')
  const [retry, load] = useState(0)
  useEffect(() => {
    let alive = true
    api<Book>({ op: 'knowledge', action: 'list' })
      .then((b) => {
        if (alive) set(b)
      })
      .catch((e) => {
        if (alive) fail(e.message)
      })
    return () => {
      alive = false
    }
  }, [retry, data, clock])
  const facts = book?.facts || []
  const past = new Set(facts.filter((f) => f.superseded).map((f) => f.id))
  const [lessons, showLessons] = useState(false)
  const [lesson, setLesson] = useState(false)
  const [reviewsOnly, filter] = useState(false)
  const pending = facts.filter((f) => !f.superseded && recheck(f))
  const visible = (reviewsOnly ? pending : facts)
    .filter((f) => !lessons || f.fact.startsWith('Lesson · '))
    .filter((f) =>
      [f.project, f.source, f.quote, f.task, f.fact, '#' + f.id]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    )
    .reverse()
  const task = data.tasks.find((t) => t.spec.id === link)
  const start = (f?: Fact, asLesson = false) => {
    setLesson(asLesson || !!f?.fact.startsWith('Lesson · '))
    choose(f || null)
    select(f?.task || '')
    ask(undefined)
    window.scrollTo(0, 0)
  }
  async function apply(action: string, id: number, value?: object) {
    wait(true)
    fail('')
    try {
      set(
        await api<Book>({
          op: 'knowledge',
          action,
          revision: book?.revision,
          id,
          confirm: true,
          value,
        }),
      )
      choose(undefined)
      ask(undefined)
      search('')
      showLessons(false)
      filter(false)
      notice(
        action === 'remove'
          ? 'Fact removed'
          : action === 'verify'
            ? 'Review recorded'
            : 'Fact saved',
      )
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <div className="workStack">
      <section className="panel workStack">
        <div className="toolbar">
          <h2>Project notebook</h2>
          <button className="primary" disabled={busy || !book} onClick={() => start()}>
            Add fact
          </button>
        </div>
        <p>
          Only facts you add here are saved. They stay out of model suggestions and handoffs.
          Verification records your review of the source.
        </p>
        <div className="actions">
          <button disabled={busy || !book} onClick={() => start(undefined, true)}>
            Add lesson
          </button>
          <button aria-pressed={lessons} onClick={() => showLessons(!lessons)}>
            {lessons ? 'Show facts and lessons' : 'Only lessons'}
          </button>
        </div>
        <Field name="Search facts">
          <input
            type="search"
            value={query}
            placeholder="Project, source, quote or task"
            onChange={(e) => search(e.target.value)}
          />
        </Field>
        {(pending.length > 0 || reviewsOnly) && (
          <div className="actions">
            <button aria-pressed={reviewsOnly} onClick={() => filter(!reviewsOnly)}>
              {reviewsOnly ? 'Show all facts' : 'Recheck linked evidence (' + pending.length + ')'}
            </button>
          </div>
        )}
        <ErrorBox error={error} />
        {error && (
          <button
            onClick={() => {
              fail('')
              choose(undefined)
              ask(undefined)
              load(retry + 1)
            }}
          >
            Reload facts
          </button>
        )}
      </section>
      {edit !== undefined && (
        <form
          className="panel workStack"
          onSubmit={(e) => {
            e.preventDefault()
            const d = new FormData(e.currentTarget)
            const get = (key: string) => String(d.get(key) || '').trim()
            apply('save', edit?.id || 0, {
              project: get('project'),
              fact: (lesson ? 'Lesson · ' : '') + get('fact'),
              quote: get('quote'),
              source: get('source'),
              task: link,
              event: Number(get('event')),
            })
          }}
          key={edit?.id || (lesson ? 'lesson' : 'fact')}
        >
          <h2>
            {lesson
              ? edit
                ? 'Revise lesson'
                : 'New lesson'
              : edit
                ? 'Replace fact #' + edit.id
                : 'New fact'}
          </h2>
          {lesson && (
            <p>
              Write what you would change next time. Link the source or event that supports it. Only
              you decide when to use it.
            </p>
          )}
          <Field name="Project">
            <input
              autoFocus={!edit}
              required
              name="project"
              readOnly={!!edit}
              defaultValue={edit?.project}
              maxLength={80}
              list="projectNames"
            />
          </Field>
          <datalist id="projectNames">
            {[
              ...new Set(
                Object.values(data.planning.plan)
                  .map((p) => p.project)
                  .filter(Boolean),
              ),
            ].map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
          <Field name={lesson ? 'Lesson' : 'Fact'}>
            <input
              required
              name="fact"
              defaultValue={lesson ? edit?.fact.slice(9) : edit?.fact}
              maxLength={lesson ? 591 : 600}
            />
          </Field>
          <Field name="Source">
            <input
              required
              name="source"
              defaultValue={edit?.source}
              maxLength={300}
              placeholder="Document or interview reference"
            />
          </Field>
          <Field name="Supporting quote or evidence">
            <input required name="quote" defaultValue={edit?.quote} maxLength={1200} />
          </Field>
          <div className="two">
            <Field name="Related task">
              <select value={link} onChange={(e) => select(e.target.value)}>
                <option value="">No linked task</option>
                {data.tasks.map((t) => (
                  <option value={t.spec.id} key={t.spec.id}>
                    {taskName(t)}
                  </option>
                ))}
              </select>
            </Field>
            {task && (
              <Field name="Event number (optional)">
                <input
                  key={link}
                  type="number"
                  min={1}
                  max={task.history.length}
                  disabled={!task.history.length}
                  name="event"
                  defaultValue={edit?.task === link && edit.event ? edit.event : ''}
                />
              </Field>
            )}
          </div>
          <div className="actions">
            <button className="primary" disabled={busy}>
              {lesson ? 'Save lesson' : edit ? 'Save replacement' : 'Save fact'}
            </button>
            <button type="button" onClick={() => choose(undefined)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {!visible.length && book && (
        <p className="panel">
          {facts.length
            ? 'No facts match this search.'
            : 'Start with a decision or finding you expect to use again.'}
        </p>
      )}
      {visible.map((f) => (
        <article key={f.id} className="panel workStack">
          <div className="toolbar">
            <strong>
              {f.project} · #{f.id}
            </strong>
            <span className="tag">
              {past.has(f.id)
                ? 'Superseded'
                : recheck(f)
                  ? 'Recheck evidence'
                  : f.verified
                    ? 'Reviewed'
                    : 'Needs review'}
            </span>
          </div>
          <h3>{f.fact}</h3>
          <p className="excerpt">{f.quote}</p>
          <small>
            {f.source} · Saved {new Date(f.created).toLocaleDateString()}{' '}
            {f.verified && ' · Last reviewed ' + new Date(f.verified).toLocaleDateString()}{' '}
            {f.replaces > 0 && ' · Replaces #' + f.replaces}
          </small>
          {recheck(f) && !f.superseded && (
            <p className="callout">
              {f.support === 'missing'
                ? 'The linked task or record is unavailable.'
                : 'The linked evidence needs another review.'}{' '}
              Check the original record, then replace this fact with a current reference. Its
              earlier review date stays in history.
            </p>
          )}
          {f.support === 'current' && <small>Linked evidence is current</small>}
          <div className="actions">
            {f.task && f.support !== 'missing' && (
              <button
                onClick={() => {
                  const task = data.tasks.find((x) => x.spec.id === f.task)
                  if (task && f.event) open({ kind: 'record', task, action: String(f.event) })
                  else go('Evidence', f.task)
                }}
              >
                View {f.task}
                {f.event ? ' #' + f.event : ''}
              </button>
            )}
            {!past.has(f.id) && (
              <>
                {!recheck(f) && (
                  <button onClick={() => ask({ fact: f, type: 'verify' })}>Verify</button>
                )}
                <button onClick={() => start(f)}>Replace</button>
              </>
            )}
            <button onClick={() => ask({ fact: f, type: 'remove' })}>Remove</button>
          </div>
          {action?.fact.id === f.id && (
            <div className="callout workStack">
              <p>
                {action.type === 'remove'
                  ? 'Remove the fact and its quotation from this notebook? Backups keep earlier copies.'
                  : 'Have you checked the supporting material and confirmed this fact?'}
              </p>
              <div className="actions">
                <button disabled={busy} onClick={() => apply(action.type, f.id)}>
                  {action.type === 'verify' ? 'Confirm verification' : 'Confirm removal'}
                </button>
                <button onClick={() => ask(undefined)}>Cancel</button>
              </div>
            </div>
          )}
        </article>
      ))}
    </div>
  )
}
