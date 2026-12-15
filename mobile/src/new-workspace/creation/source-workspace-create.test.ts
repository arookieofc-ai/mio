import { describe, expect, it } from 'vitest'
import { createFakeRpcClient } from '../../mobile-web-shell/test-support/bridge-host-test-fakes'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { MobileComposerCreateSelection } from '../source-selection/mobile-composer-source-types'
import { resolveComposerSelectionBase } from './source-workspace-create'

const workItemSelection: Extract<MobileComposerCreateSelection, { kind: 'work-item' }> = {
  kind: 'work-item',
  item: {
    provider: 'github',
    type: 'issue',
    repoId: 'repo-1',
    number: 57398,
    title: 'Open ChatUI for task workspaces',
    url: 'https://github.com/stablyai/orca/issues/57398'
  }
}

describe('resolveComposerSelectionBase', () => {
  it.each([
    { provider: 'github' as const, type: 'pr' as const },
    { provider: 'gitlab' as const, type: 'mr' as const }
  ])('rejects when the $type cannot be resolved', async (review) => {
    const client: RpcClient = {
      ...createFakeRpcClient(),
      sendRequest: async () => ({
        id: 'rpc-1',
        ok: true,
        result: { error: 'Failed to fetch the branch.' }
      })
    }
    const selection = {
      ...workItemSelection,
      item: { ...workItemSelection.item, ...review }
    }

    await expect(resolveComposerSelectionBase(client, selection, 'repo-1')).rejects.toThrow(
      'Failed to fetch the branch.'
    )
  })
})
