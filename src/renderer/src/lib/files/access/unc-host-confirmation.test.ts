// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  formatUncHostNotAllowedMessage,
  isUncHostAccessCancelledError,
  UncHostAccessCancelledError
} from '../../../../../shared/file-access/local-file-access'
import {
  clearCancelledUncHostsForTest,
  confirmUncHostAccess,
  registerUncHostConfirmationHandler,
  withUncHostConfirmation
} from './unc-host-confirmation'
import { clearUncHostApprovalsForTest, isUncHostApprovedForAccess } from './unc-host-approval'
import { registeredLocalShareRoots } from './unc-host-local-path-gate'
import { shouldRetryFileLoadError } from '@/components/editor/loading/useEditorPanelFileLoadRetry'

afterEach(() => {
  clearCancelledUncHostsForTest()
  clearUncHostApprovalsForTest()
  vi.unstubAllGlobals()
})

describe('UNC host confirmation retry and sticky cancel invariants', () => {
  it('revokes local share trust when a repo or folder group moves to a remote host', () => {
    const state = {
      repos: [{ id: 'repo', path: '\\\\git\\share' }],
      worktreesByRepo: { repo: [{ repoId: 'repo', path: '\\\\git\\share' }] },
      projectGroups: [{ id: 'group', parentGroupId: null }],
      folderWorkspaces: [{ id: 'folder', projectGroupId: 'group', folderPath: '\\\\docs\\share' }]
    }
    expect(registeredLocalShareRoots(state)).toEqual(['\\\\git\\share', '\\\\docs\\share'])
    expect(
      registeredLocalShareRoots({
        ...state,
        repos: [{ ...state.repos[0], connectionId: 'ssh-target' }]
      })
    ).toEqual(['\\\\docs\\share'])
    expect(
      registeredLocalShareRoots({
        ...state,
        projectGroups: [{ ...state.projectGroups[0], executionHostId: 'runtime:paired' }]
      })
    ).toEqual(['\\\\git\\share'])
  })

  it('keeps background reads cancelled until a user explicitly approves the host', async ({
    onTestFinished
  }) => {
    vi.stubGlobal('window', {
      api: { shell: { confirmUncHostAccess } }
    })
    let decision: 'cancel' | 'allow-once' = 'cancel'
    onTestFinished(registerUncHostConfirmationHandler(async () => decision))
    const readOp = async () => {
      if (!isUncHostApprovedForAccess('NAS.CORP')) {
        throw new Error(formatUncHostNotAllowedMessage('nas.corp'))
      }
      return 'ok'
    }

    const firstErr = await withUncHostConfirmation(readOp, { stickyCancel: true }).catch(
      (err: unknown) => err
    )
    expect(isUncHostAccessCancelledError(firstErr)).toBe(true)
    expect(shouldRetryFileLoadError(firstErr instanceof Error ? firstErr.message : '')).toBe(false)
    decision = 'allow-once'
    await expect(withUncHostConfirmation(readOp, { stickyCancel: true })).rejects.toBeInstanceOf(
      UncHostAccessCancelledError
    )
    expect(isUncHostApprovedForAccess('nas.corp')).toBe(false)
    await expect(withUncHostConfirmation(readOp)).resolves.toBe('ok')
    expect(isUncHostApprovedForAccess('other.corp')).toBe(false)
  })
})
