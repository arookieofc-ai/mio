import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { agentSessionRecordFixture } from '../../native-chat/testing/agent-session-record-test-fixture'
import { acpLaunchSpecFor } from '../launch/acp-launch-registry'
import { AcpAtRestCommandCatalog } from './acp-at-rest-commands'

it('returns a missing ACP CLI without taking a saturated semaphore slot', async () => {
  const spec = acpLaunchSpecFor('omp')
  if (!spec) {
    throw new Error('no ACP launch spec for omp')
  }
  const root = await mkdtemp(join(tmpdir(), 'mio-acp-at-rest-missing-'))
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  let versions: PromiseWithResolvers<{ version: string | null }> | undefined
  let catalog: AcpAtRestCommandCatalog | undefined
  try {
    const installed = join(root, 'installed')
    const empty = join(root, 'empty')
    for (const directory of ['one', 'two', 'three']) {
      await mkdir(join(root, directory))
    }
    await mkdir(installed)
    await mkdir(empty)
    versions = Promise.withResolvers<{ version: string | null }>()
    let environmentReads = 0
    const probeVersion = vi.fn(async () => versions!.promise)
    const connect = vi.fn(() => {
      throw new Error('installed scans should stop at the version probe')
    })
    catalog = new AcpAtRestCommandCatalog(spec, {
      resolveWorkspacePath: async (workspaceId) => join(root, workspaceId),
      resolveEnvironment: async () => {
        environmentReads += 1
        return {
          PATH: environmentReads <= 2 ? installed : empty,
          HOME: root,
          USERPROFILE: root
        }
      },
      resolveCommand: (_command, options) =>
        options?.pathEnv === installed
          ? join(installed, process.platform === 'win32' ? 'omp.cmd' : 'omp')
          : 'omp',
      probeVersion,
      connect,
      dataDirectory: root,
      resolveVisualsSkill: async () => null,
      isWindowsProcessStartTimeAvailable: () => true
    })
    const record = (sessionId: string) =>
      agentSessionRecordFixture({
        sessionId,
        provider: 'omp',
        accountHome: { variable: 'PI_CODING_AGENT_DIR', path: join(root, 'account') },
        location: {
          executionHostId: 'local',
          wslDistro: null,
          workspaceId: sessionId,
          workspaceKind: 'folder'
        }
      })

    const first = record('one')
    catalog.read(first)
    await vi.waitFor(() => expect(probeVersion).toHaveBeenCalledTimes(1))
    const second = record('two')
    catalog.read(second)
    await vi.waitFor(() => expect(probeVersion).toHaveBeenCalledTimes(2))
    expect(catalog.snapshot(first).commandsPending).toBe(true)
    expect(catalog.snapshot(second).commandsPending).toBe(true)

    const missing = record('three')
    catalog.read(missing)
    await catalog.settled(missing, 500)
    const snapshot = catalog.snapshot(missing)
    expect(snapshot.commandsPending).toBe(false)
    expect(snapshot.commands).toBeUndefined()
    expect(snapshot.retryableFailure).toBe(false)
    expect(probeVersion).toHaveBeenCalledTimes(2)
  } finally {
    versions?.resolve({ version: '1.0.0' })
    await catalog?.closeAll()
    warn.mockRestore()
    await rm(root, { recursive: true, force: true })
  }
})
