import { relative } from 'node:path'
import {
  OpenIdeaCreateTestParams,
  OpenIdeaTestCounterpartsParams
} from '../../../../../shared/rpc-contract/editor/openidea-test-navigation'
import { testCreationDestination } from '../../../../editor/openidea/openidea-test-creation'
import { searchOpenIdeaTestCounterparts } from '../../../../editor/openidea/openidea-test-counterparts'
import { createLocalFile } from '../../../../filesystem/local-file-io/filesystem-create-path'
import { resolveAuthorizedPath } from '../../../../ipc/filesystem/access/filesystem-auth'
import { windowsFsPath } from '../../../../wsl/filesystem/wsl-unc-drive-fs-path'
import { defineMethod, type RpcContext } from '../../core'
import { resolveEditorFile } from './openidea-workspace'

async function searchForSource(
  params: { worktree: string; relativePath: string; className?: string },
  ctx: RpcContext
) {
  const { binary, owner, file } = await resolveEditorFile(ctx, params)
  const result = await searchOpenIdeaTestCounterparts(binary, owner, file, params.className)
  return { root: owner.root, result }
}

export const OPENIDEA_TEST_NAVIGATION_METHODS = [
  defineMethod({
    name: 'editor.testCounterparts',
    permission: 'workspace',
    params: OpenIdeaTestCounterpartsParams,
    handler: async (params, ctx) => (await searchForSource(params, ctx)).result
  }),
  defineMethod({
    name: 'editor.createTest',
    permission: 'workspace',
    params: OpenIdeaCreateTestParams,
    handler: async (params, ctx) => {
      const { root, result } = await searchForSource(params, ctx)
      const creation = result.creation
      if (!creation || creation.fingerprint !== params.fingerprint) {
        throw new Error('The test proposal changed. Find the test again before creating it.')
      }
      const path = testCreationDestination(root, creation.relativePath)
      const destination = await resolveAuthorizedPath(path, ctx.runtime.requireStore(), {
        exactRoots: [root],
        preserveSymlink: true
      })
      if (relative(path, destination)) {
        throw new Error('The proposed test directory changed.')
      }
      await createLocalFile(windowsFsPath(destination), creation.content)
      return { relativePath: creation.relativePath }
    }
  })
]
