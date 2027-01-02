import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installFakeAppEnvironment } from '../../../../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { MioRuntimeService } from '../../../mio-runtime'
import type { RuntimeStore } from '../../../construction/runtime-store-contract'
import { RpcDispatcher } from '../../dispatcher'
import type { RpcRequest } from '../../core'
import { FLOATING_WORKSPACE_METHODS } from './floating-workspace'

function createFloatingStore() {
  const settings: {
    workspaceDir: string
    nestWorkspaces: boolean
    refreshLocalBaseRefOnWorktreeCreate: boolean
    branchPrefix: string
    branchPrefixCustom: string
    floatingTerminalTrustedCwds: string[]
  } = {
    workspaceDir: '',
    nestWorkspaces: false,
    refreshLocalBaseRefOnWorktreeCreate: false,
    branchPrefix: '',
    branchPrefixCustom: '',
    floatingTerminalTrustedCwds: []
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: floating workspace methods access only getSettings and updateSettings.
  const store = {
    getSettings: () => settings,
    updateSettings: (updates: Partial<GlobalSettings>) => {
      if (updates.floatingTerminalTrustedCwds !== undefined) {
        settings.floatingTerminalTrustedCwds = [...updates.floatingTerminalTrustedCwds]
      }
    }
  } as unknown as RuntimeStore
  return { store, settings }
}

describe('host.floating RPC methods', () => {
  let base: string
  let homeDir: string
  let userDataDir: string
  let scratchDir: string

  beforeEach(async () => {
    base = await realpath(await mkdtemp(join(tmpdir(), 'mio-floating-rpc-test-')))
    homeDir = join(base, 'home')
    userDataDir = join(base, 'user-data')
    scratchDir = join(base, 'scratch')
    await mkdir(homeDir)
    await mkdir(userDataDir)
    await mkdir(scratchDir)
    installFakeAppEnvironment({
      getPath: (name) => (name === 'home' ? homeDir : userDataDir)
    })
  })

  afterEach(async () => {
    if (base) {
      await rm(base, { recursive: true, force: true })
    }
  })

  function buildFloatingRpcHarness() {
    const { store, settings } = createFloatingStore()
    const runtime = new MioRuntimeService(store)
    const dispatcher = new RpcDispatcher({ runtime, methods: FLOATING_WORKSPACE_METHODS })
    const dispatch = (method: string, params?: unknown) => {
      const request: RpcRequest = { id: 'req-1', authToken: 'tok', method, params }
      return dispatcher.dispatch(request)
    }
    return { dispatch, settings }
  }

  it('creates the default markdown directory and trusts picker-approved directories for terminal cwd', async () => {
    const { dispatch, settings } = buildFloatingRpcHarness()
    const defaultDir = join(userDataDir, 'floating-workspace')

    await expect(dispatch('host.floating.getMarkdownDirectory')).resolves.toMatchObject({
      ok: true,
      result: defaultDir
    })

    // Before trusting, requireTrusted falls back to the app-owned floating workspace directory.
    await expect(
      dispatch('host.floating.getTerminalCwd', { path: scratchDir, requireTrusted: true })
    ).resolves.toMatchObject({
      ok: true,
      result: defaultDir
    })

    await expect(
      dispatch('host.floating.trustDirectory', { dirPath: scratchDir })
    ).resolves.toMatchObject({ ok: true })
    expect(settings.floatingTerminalTrustedCwds).toEqual([scratchDir])

    await expect(
      dispatch('host.floating.getTerminalCwd', { path: scratchDir, requireTrusted: true })
    ).resolves.toMatchObject({
      ok: true,
      result: scratchDir
    })
  })

  it('resolves markdown documents inside and outside the floating directory and rejects non-markdown files', async () => {
    const { dispatch } = buildFloatingRpcHarness()
    const floatingDir = join(userDataDir, 'floating-workspace')
    const nestedDir = join(floatingDir, 'sub')
    await mkdir(nestedDir, { recursive: true })
    const nestedDoc = join(nestedDir, 'plan.md')
    const externalDoc = join(scratchDir, 'outside.mdx')
    const plainText = join(scratchDir, 'plain.txt')
    await writeFile(nestedDoc, '# Plan', 'utf8')
    await writeFile(externalDoc, '# Outside', 'utf8')
    await writeFile(plainText, 'not markdown', 'utf8')

    await expect(
      dispatch('host.floating.resolveMarkdownDocument', {
        filePath: nestedDoc,
        directory: floatingDir
      })
    ).resolves.toMatchObject({
      ok: true,
      result: {
        filePath: nestedDoc,
        relativePath: 'sub/plan.md',
        basename: 'plan.md',
        name: 'plan'
      }
    })

    await expect(
      dispatch('host.floating.resolveMarkdownDocument', {
        filePath: externalDoc,
        directory: floatingDir
      })
    ).resolves.toMatchObject({
      ok: true,
      result: {
        filePath: externalDoc,
        relativePath: 'outside.mdx',
        basename: 'outside.mdx',
        name: 'outside'
      }
    })

    await expect(
      dispatch('host.floating.resolveMarkdownDocument', {
        filePath: plainText,
        directory: floatingDir
      })
    ).resolves.toMatchObject({
      ok: false,
      error: { message: 'Selected file must be a Markdown document' }
    })
  })
})
