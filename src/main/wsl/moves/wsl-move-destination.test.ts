import { expect, it } from 'vitest'
import { parseWslMoveCatalogState } from './wsl-move-destination'

it('accepts a committed WSL catalog only when its receipt proves this move', () => {
  const expected = { migrationId: 'move-1', manifestSha256: 'a'.repeat(64) }
  const receipt = {
    ...expected,
    version: 1,
    importedAt: '2026-12-20T12:00:00.000Z',
    source: {
      kind: 'local-wsl',
      distro: 'Ubuntu',
      generation: 1,
      scopeRepoIds: ['repo'],
      scopeFolderWorkspaceIds: []
    },
    repositoryIds: ['repo'],
    projectGroupIds: [],
    folderWorkspaceIds: []
  }
  const committed = { ...expected, state: 'committed', receipt }
  expect(parseWslMoveCatalogState(expected, committed)).toEqual(committed)
  expect(() =>
    parseWslMoveCatalogState(expected, {
      ...committed,
      receipt: { ...receipt, migrationId: 'other-move' }
    })
  ).toThrow('wsl_move_destination_reply_mismatch')
  expect(() =>
    parseWslMoveCatalogState(expected, {
      ...committed,
      manifestSha256: 'b'.repeat(64)
    })
  ).toThrow('wsl_move_destination_reply_mismatch')
})
