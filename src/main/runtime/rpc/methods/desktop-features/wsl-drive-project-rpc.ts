import { hostAdminMethod, workspaceMethod } from '../method-by-permission'
import type {
  WslDriveProjectBlocker,
  WslDriveProjectConversionResult,
  WslDriveProjectPreview
} from '../../../../../shared/wsl-move/wsl-drive-project-types'
import {
  WslDriveProjectConvertParams,
  WslDriveProjectPreviewParams
} from '../../../../../shared/rpc-contract/desktop-features/desktop-feature-params'

export const WSL_DRIVE_PROJECT_RPC_METHODS = [
  workspaceMethod(
    'wslDriveProject.preview',
    WslDriveProjectPreviewParams,
    async (params): Promise<WslDriveProjectPreview> => {
      const blockers: WslDriveProjectBlocker[] =
        process.platform === 'win32' ? [{ kind: 'not-wsl-runtime' }] : [{ kind: 'not-wsl-runtime' }]
      return {
        projectId: params.projectId,
        distro: null,
        repos: [],
        blockers
      }
    }
  ),
  hostAdminMethod(
    'wslDriveProject.convert',
    WslDriveProjectConvertParams,
    async (): Promise<WslDriveProjectConversionResult> => ({
      ok: false,
      blockers: [{ kind: 'not-wsl-runtime' }]
    })
  )
]
