import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import {
  claimExitedNodeDaemon,
  readNodeDaemonRuns,
  startNodeDaemonRun
} from './node-daemon-run-record'

it('lets only one launcher claim a matching crash marker and excludes clean exits', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mio-daemon-run-'))
  const run = {
    launchNonce: 'crash-1',
    pid: 4242,
    startedAtMs: 1700000000000,
    bootId: 'boot-1',
    windowsLogonId: 'S-1-5-5-0-111',
    socketPath: join(dir, 'daemon.sock'),
    tokenPath: join(dir, 'daemon.token')
  }
  try {
    await startNodeDaemonRun(dir, run)
    const clean = await startNodeDaemonRun(dir, { ...run, launchNonce: 'clean-2' })
    await clean?.end()
    await writeFile(join(dir, 'node-daemon-run-other.json'), JSON.stringify(run))
    const markers = await readNodeDaemonRuns(dir)
    expect(markers.map(({ launchNonce, windowsLogonId }) => [launchNonce, windowsLogonId])).toEqual(
      [['crash-1', 'S-1-5-5-0-111']]
    )
    const claims = await Promise.all([
      claimExitedNodeDaemon(dir, run),
      claimExitedNodeDaemon(dir, run)
    ])
    expect(claims.sort()).toEqual([false, true])
    expect(await readNodeDaemonRuns(dir)).toEqual([])
    expect(await startNodeDaemonRun(dir, { ...run, launchNonce: '../escape' })).toBeNull()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
