import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

import { chromium } from 'playwright-core'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { execFileSync, spawn } from 'node:child_process'
import { resolve } from 'node:path'
const base = resolve(import.meta.dirname, '..')
process.chdir(import.meta.dirname)
const backend = process.argv[2]
const round = Number(process.env.CENTER_STRESS_ROUND || 0)
assert([0, 1, 2].includes(round))
const qualify = process.env.CENTER_QUALIFY === '1'
const reference = process.env.CENTER_BASELINE
const paired = ['v02', 'v021', 'v022', 'v03', 'v031', 'v032', 'v033', 'v034'].includes(reference)
const workers = Number(process.env.CENTER_WORKERS || 8)
if (paired) assert(qualify && [8, 12].includes(workers))
const refreshOnly = process.env.CENTER_MEASURE_REFRESH === '1'
assert(!qualify || round, 'Qualification requires eight workers in round 1 or 2')
assert(!refreshOnly || !round, 'Measure refresh separately from navigation')
const compareActivity =
  refreshOnly || qualify || !!round || process.env.CENTER_COMPARE_ACTIVITY === '1'
const baseline = paired ? reference : qualify || refreshOnly ? '521d490' : compareActivity ? '5b29865' : 'cda3173'
const first = Number(process.argv[3] ?? 0)
const end = Number(process.argv[4] ?? 10)
assert(['blood', 'rust'].includes(backend))
assert(Number.isInteger(first) && Number.isInteger(end) && 0 <= first && first < end && end <= 10)
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  headless: true,
})
const json = async (path) => JSON.parse(await readFile(path, 'utf8'))
let dir
try {
  dir = await mkdtemp(base + '/target/audit-browser-')
  const cli = (...args) =>
    execFileSync(
      base + '/target/release/' + (backend === 'blood' ? 'center-blood' : 'center'),
      args,
      { env: { CENTER_DIR: dir }, stdio: 'pipe' },
    ).toString()
  const seed = await json('../examples/task.json')
  for (const id of ['east', 'west']) {
    await writeFile(dir + '/input', JSON.stringify({ ...seed, id, goal: 'Review proposal ' + id }))
    cli('new', dir + '/input', '../examples/skill.json')
  }
  try {
    cli('request', 'east', 'briefing', 'local', 'draft', 'write', 'document.md', '80')
  } catch (err) {
    if (err.status !== 2) throw err
  }
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const server = spawn('python3', [
    '-B',
    'server.py',
    '--backend',
    backend,
    '--port',
    '0',
    '--store',
    dir,
  ])
  try {
    const origin = (await once(server.stdout, 'data'))[0]
      .toString()
      .match(/http:\/\/127.0.0.1:\d+/)[0]
    cli('envelope', 'week', '100', 'east', 'west')
    cli('approve', 'east', '1', 'Reviewed')
    cli('incident', 'east', '1', '130', 'Invoice')
    cli('loss', 'east', '1', '130', 'Invoice reference', 'Reviewed')
    cli('refund', 'east', '1', '40', 'Statement adjustment')
    const t = await json(dir + '/west.json')
    for (let i = 1; i <= 498; i++) {
      const id = 'test' + i
      await writeFile(
        dir + '/' + id + '.json',
        JSON.stringify({
          version: 2,
          spec: { ...t.spec, id, goal: 'Review task ' + i },
          skills: t.skills,
          history: [],
        }),
      )
    }

    // Alternate trusted local builds on one tab and unchanged store. Both timers
    // refer to the same real activation. There is no API stub or mocked clock.
    const history = await json(
      '../comparison/results/' +
        (paired ? reference : qualify || refreshOnly ? 'response' : compareActivity ? 'navigation' : 'software') +
        '.json',
    )
    const previous = paired ? history : qualify || refreshOnly ? history.rounds[0] : history
    let version
    const hashes = {}
    for (const file of ['app.js', 'app.css']) {
      const files = {}
      for (const dir of ['public', '../target/baseline-' + baseline]) {
        const name = dir === 'public' ? 'current' : 'baseline'
        files[name] = await readFile(resolve(dir, file))
        const hash = createHash('sha256').update(files[name]).digest('hex')
        if (name === 'baseline')
          assert.equal(
            hash,
            compareActivity
              ? previous.hashes['current/' + file]
              : previous.sha256['dashboard/public/' + file],
          )
        hashes[name + '/' + file] = hash
      }
      await page.route(origin + '/' + file, (route) =>
        route.fulfill({
          body: files[version],
          contentType: file === 'app.js' ? 'application/javascript' : 'text/css',
        }),
      )
    }
    console.log(
      JSON.stringify({
        backend,
        hashes,
        chrome: browser.version(),
        round,
        compareActivity,
        qualify,
        ...(qualify ? { release: baseline } : {}),
        ...(paired ? { workers } : {}),
      }),
    )
    // Linux scheduler counters are sampled outside the original two timers.
    // PID comes from this private Chromium instance. Do not walk host processes.
    const scheduling = reference === 'v034'
    const browserSession = scheduling && await browser.newBrowserCDPSession()
    const chrome = browserSession &&
      (await browserSession.send('SystemInfo.getProcessInfo')).processInfo.find(p => p.type === 'browser').id
    const scheduler = async () => (await Promise.all([process.pid, chrome].map(async pid => {
      const [cpu, waiting] = (await readFile('/proc/' + pid + '/schedstat', 'utf8')).split(' ').map(Number)
      return [cpu / 1e6, waiting / 1e6]
    }))).flat()
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Performance.enable', { timeDomain: 'threadTicks' })
    const metrics = async () =>
      Object.fromEntries(
        (await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]),
      )
    await page.addInitScript((trace) => {
      let down
      if (trace) document.addEventListener('pointerdown', e => {
        if (e.target.closest('a[href="#projects"]')) down = performance.now()
      }, true)
      document.addEventListener(
        'click',
        (e) => {
          if (!e.target.closest('a[href="#projects"]')) return
          const t = performance.now()
          const clicked = performance.timeOrigin + t
          const input = trace ? [t - down, t - e.timeStamp] : null
          down = undefined
          window.completed = new Promise((resolve) => {
            function ready() {
              const cards = document.querySelectorAll('.workNode')
              if (
                cards.length === 24 &&
                cards[0].getBoundingClientRect().height > 0 &&
                getComputedStyle(cards[0]).visibility === 'visible'
              ) {
                const visible = performance.now() - t
                requestAnimationFrame(() => resolve({ frame: performance.now() - t, visible, clicked, input }))
              } else requestAnimationFrame(ready)
            }
            requestAnimationFrame(ready)
          })
        },
        true,
      )
    }, scheduling)
    const cpus = (await readFile('/proc/self/status', 'utf8')).match(
      /Cpus_allowed_list:\s*([0-9,-]+)/,
    )[1]
    const stats = async () => {
      const rows = (await readFile('/proc/stat', 'utf8')).split('\n')
      const counters = cpus.split(',').flatMap((part) => {
        const [a, b = a] = part.split('-').map(Number)
        return Array.from({ length: b - a + 1 }, (_, i) =>
          rows
            .find((s) => s.startsWith('cpu' + (a + i) + ' '))
            .trim()
            .split(/\s+/)
            .slice(1, 9)
            .map(Number),
        )
      })
      assert.equal(counters.length, 4, 'Run with four distinct logical CPUs via navigation-load.sh')
      const load = Number((await readFile('/proc/loadavg', 'utf8')).split(' ')[0])
      return {
        load,
        total: counters.flat().reduce((a, b) => a + b),
        idle: counters.reduce((a, c) => a + c[3] + c[4], 0),
      }
    }
    for (let block = first; block < end; block++) {
      version =
        (block + Number(round === 2)) % 2 === (backend === 'blood' ? 0 : 1) ? 'baseline' : 'current'
      if (block === first) await page.goto(origin + '/#projects')
      else await page.reload()
      await page.locator('.workNode').nth(23).waitFor()
      await page.evaluate(() => document.fonts.ready)
      await page.getByText('1–24 of 500', { exact: true }).waitFor()
      assert.equal(
        await page.locator('.landingView').count(),
        compareActivity || version === 'current' ? 1 : 0,
      )
      for (const activity of [false, true]) {
        if (activity) {
          await click('Activity')
          await page.getByLabel('Follow task').selectOption('east')
          assert.equal(await page.locator('.inspector option').count(), 500)
          await page.getByRole('button', { name: 'Full task history' }).waitFor()
        }
        if (refreshOnly) {
          // Isolate unchanged refresh with both views warm. This diagnostic
          // has a separate output format and cannot qualify as navigation.
          await page.getByRole('link', { name: 'Overview', exact: true }).click()
          await page.locator('.workNode').first().waitFor({ state: 'hidden' })
          await page.getByRole('link', { name: 'Projects', exact: true }).click()
          await page.locator('.workNode').nth(23).waitFor()
          const refresh = []
          for (let i = 0; i <= 10; i++) {
            const response = page.waitForResponse(
              (r) =>
                r.url() === origin + '/api' &&
                r.request().postDataJSON()?.op === 'state' &&
                !!r.request().postDataJSON()?.ifCurrent,
            )
            const a = await metrics()
            await page.evaluate(() => window.dispatchEvent(new Event('focus')))
            assert.deepEqual(await (await response).json(), { unchanged: true })
            await page.evaluate(
              () =>
                new Promise((done) =>
                  requestAnimationFrame(() => requestAnimationFrame(() => done())),
                ),
            )
            const b = await metrics()
            if (i)
              refresh.push(
                ['ThreadTime', 'ScriptDuration'].map((k) => +((b[k] - a[k]) * 1000).toFixed(2)),
              )
          }
          assert.equal(await page.locator('.workNode:visible').count(), 24)
          assert.deepEqual(errors, [])
          console.log(JSON.stringify({ backend, block, version, activity, refresh }))
          continue
        }
        const before = await stats()
        const observations = []
        const traces = []
        const schedulerMs = []
        for (let i = 0; i <= 10; i++) {
          await page.getByRole('link', { name: 'Overview', exact: true }).click()
          await page.locator('.workNode').first().waitFor({ state: 'hidden' })
          await page.evaluate(() => {
            window.completed = undefined
          })
          const a = await metrics()
          const initial = scheduling && await scheduler()
          const start = performance.now()
          await page.getByRole('link', { name: 'Projects', exact: true }).click()
          await page.locator('.workNode').nth(23).waitFor()
          const driver = performance.now() - start
          const b = await metrics()
          const final = scheduling && await scheduler()
          const { frame, visible, clicked, input } = await page.evaluate(() => window.completed)
          if (scheduling && i) {
            const sample = [...final.map((value, k) => value - initial[k]), ...input]
            assert(sample.every(Number.isFinite))
            schedulerMs.push(sample.map(n => +n.toFixed(2)))
          }
          // The automation driver and Chromium use the same machine clock.
          // Keep its approximate dispatch interval separate from the two gate timers.
          if (paired && i)
            traces.push([clicked - (performance.timeOrigin + start), visible].map((v) => +v.toFixed(1)))
          const times = [
            driver,
            frame,
            ...['ThreadTime', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration'].map(
              (k) => (b[k] - a[k]) * 1000,
            ),
          ]
          assert(times.every(Number.isFinite))
          if (i) observations.push(times.map((n) => Math.round(n * 10) / 10))
        }
        const after = await stats()
        assert.equal(await page.locator('.workNode:visible').count(), 24)
        assert.equal(await page.getByLabel('Follow task').count(), Number(activity))
        if (activity) assert.equal(await page.getByLabel('Follow task').inputValue(), 'east')
        assert.deepEqual(errors, [])
        const busy = +(
          100 *
          (1 - (after.idle - before.idle) / (after.total - before.total))
        ).toFixed(2)
        console.log(
          JSON.stringify({
            backend,
            block,
            version,
            activity,
            cpus,
            busy,
            load: [before.load, after.load],
            observations,
            ...(paired ? { traces } : {}),
            ...(scheduling ? { schedulerMs } : {}),
          }),
        )
      }
    }
  } finally {
    if (server.pid && server.exitCode === null && server.signalCode === null) {
      const exited = once(server, 'exit')
      server.kill('SIGTERM')
      await exited
    }
  }
} finally {
  try {
    await browser.close()
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true })
  }
}
