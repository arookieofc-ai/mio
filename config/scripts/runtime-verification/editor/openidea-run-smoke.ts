import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { acquireOpenIdeaProject } from '../../../../src/main/editor/openidea/openidea-project'
import { runProjectOperation } from '../../../../src/main/editor/openidea/openidea-project-run'
import type {
  OpenIdeaRunOperation,
  ProjectRunSnapshot
} from '../../../../src/shared/rpc-contract/editor/openidea-run'

export async function verifyProjectRuns(binary: string, root: string) {
  const owner = { root, worktreeId: 'folder:run-probe', caller: 'run-probe', inheritTrust: true }
  const call = (op: OpenIdeaRunOperation) => runProjectOperation(binary, owner, op)
  const file = 'tide.test.cjs'
  await mkdir(join(root, 'target/surefire-reports'), { recursive: true })
  await Promise.all([
    writeFile(
      join(root, 'package.json'),
      JSON.stringify({
        name: 'run-probe',
        scripts: {
          test: `node --test --test-reporter=junit --test-reporter-destination=target/surefire-reports/TEST-node.xml ${file}`,
          wait: 'node wait.cjs'
        }
      })
    ),
    writeFile(
      join(root, file),
      [
        "const test = require('node:test'), assert = require('node:assert/strict')",
        "require('node:fs').appendFileSync('starts.log', 'started\\n')",
        "test('succeeds', () => assert.ok(true))",
        "test('fails', () => assert.equal(1, 2))"
      ].join('\n')
    ),
    writeFile(join(root, 'wait.cjs'), "console.log('runner-is-live'); setInterval(() => {}, 1000)")
  ])
  const held = await acquireOpenIdeaProject(binary, owner)
  try {
    const catalog = await call({ kind: 'catalog' })
    assert.ok(catalog.kind === 'catalog')
    function launch(configId: string) {
      assert.ok(catalog.kind === 'catalog')
      const config = catalog.configs.find((item) => item.id === configId)
      assert.ok(config)
      return { kind: 'start', handle: randomUUID(), configId, revision: config.revision } as const
    }
    async function wait(handle: string, ready: (run: ProjectRunSnapshot) => boolean) {
      const signal = AbortSignal.timeout(30_000)
      for (;;) {
        const reply = await call({ kind: 'read', handle, offset: 0 })
        assert.ok(reply.kind === 'run')
        assert.equal(reply.run.error, '')
        if (ready(reply.run)) {
          return reply.run
        }
        await delay(100, undefined, { signal })
      }
    }
    const test = launch('npm:test')
    await Promise.all([call(test), call(test)])
    const result = await wait(test.handle, (r) => r.state === 'finished')
    assert.equal(await readFile(join(root, 'starts.log'), 'utf8'), 'started\n')
    assert.deepEqual([result.exitCode, result.total, result.failed], [1, 2, 1])
    const failed = result.tests.find((entry) => entry.status === 'failed')
    assert.ok(failed)
    const source = await call({ kind: 'source', handle: test.handle, index: failed.index })
    assert.ok(source.kind === 'source')
    assert.equal(source.location?.relativePath, file)
    assert.equal(source.location.line, 4)
    for (const other of [
      { ...owner, caller: 'other' },
      { ...owner, worktreeId: 'other' }
    ]) {
      await assert.rejects(
        runProjectOperation(binary, other, { kind: 'read', handle: test.handle, offset: 0 }),
        /unavailable/
      )
    }
    const live = launch('npm:wait')
    await call(live)
    await wait(live.handle, (r) => r.output.includes('runner-is-live'))
    await assert.rejects(
      runProjectOperation(binary, { ...owner, worktreeId: 'alias' }, launch('npm:wait')),
      /another workspace/
    )
    await call({ kind: 'stop', handle: live.handle })
    await wait(live.handle, (r) => r.state === 'stopped')
  } finally {
    held.server.close()
    held.release()
  }
}
