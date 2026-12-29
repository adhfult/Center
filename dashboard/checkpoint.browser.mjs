import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const base = resolve(import.meta.dirname, '..')
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  headless: true,
})
try {
  for (const backend of ['blood', 'rust']) {
    const dir = await mkdtemp(base + '/target/checkpoint-')
    const cli = (...args) =>
      execFileSync(
        base + '/target/release/' + (backend === 'blood' ? 'center-blood' : 'center'),
        args,
        { env: { CENTER_DIR: dir } },
      )
    const page = await browser.newPage({ viewport: { width: 350, height: 844 } })
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    const click = (name) => page.getByRole('button', { name, exact: true }).click()
    let server
    try {
      cli('new', base + '/examples/task.json', base + '/examples/skill.json')
      cli('evidence', 'brief', 'decision', 'Review', 'PRIVATE_TEXT')
      server = spawn('python3', [
        '-B',
        base + '/dashboard/server.py',
        '--backend',
        backend,
        '--port',
        '0',
        '--store',
        dir,
      ])
      const origin = (await once(server.stdout, 'data'))[0]
        .toString()
        .match(/http:\/\/127\.0\.0\.1:\d+/)[0]
      await page.goto(origin + '/#today')
      await click('Workspace settings')
      await page.getByText('Backups and recovery', { exact: true }).click()
      const pending = page.waitForEvent('download')
      await click('Download checkpoint')
      const download = await pending
      assert.match(download.suggestedFilename(), /^center-checkpoint-.*\.json$/)
      const raw = await readFile(await download.path())
      assert.equal(JSON.parse(raw).tasks.brief.revision, 1)
      assert(!raw.includes('PRIVATE_TEXT'))
      const input = page.getByLabel('Trusted checkpoint · JSON')
      await input.setInputFiles({
        name: 'checkpoint.json',
        mimeType: 'application/json',
        buffer: raw,
      })
      await click('Compare checkpoint')
      const match = page.getByText('Task records and funding matched at comparison time')
      await match.waitFor()
      cli('evidence', 'brief', 'decision', 'Review', 'Wait')
      await click('Compare checkpoint')
      await page.getByText(/More events, continuity unverified/).waitFor()
      assert.equal(await match.count(), 0)
      await page.getByRole('region', {name: 'Checkpoint comparison'}).getByRole('combobox').selectOption('unverified')
      await page.getByText('brief · More events · unverified').waitFor()
      assert(await page.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth))
      await input.setInputFiles({
        name: 'bad.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{}'),
      })
      await click('Compare checkpoint')
      await page.locator('dialog [role=alert]').waitFor()
      assert.equal(await page.locator('.checkpointReport').count(), 0)
      await input.setInputFiles({
        name: 'bom.json',
        mimeType: 'application/json',
        buffer: Buffer.concat([Buffer.from([239, 187, 191]), raw]),
      })
      await click('Compare checkpoint')
      await page.locator('dialog [role=alert]').waitFor()
      assert.equal(await page.locator('.checkpointReport').count(), 0)
      assert.deepEqual(errors, [])
      console.log(backend, 'checkpoint download, match, changed workspace and invalid file passed')
    } finally {
      server?.kill('SIGTERM')
      await page.close()
      await rm(dir, { recursive: true, force: true })
    }
  }
} finally {
  await browser.close()
}
