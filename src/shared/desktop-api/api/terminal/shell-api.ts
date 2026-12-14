import type { RepoIconPickResult } from '../../../repository/appearance/repo-icon-pick-failure-copy'
import type { ExecutionHostId } from '../../../execution-host/execution-host'
import type { ShellPathExistence } from '../../../file-access/path-existence-batch'
import type {
  ShellOpenExternalEditorRequest,
  ShellOpenExternalEditorResult,
  ShellOpenFileResult,
  ShellOpenLocalPathResult
} from '../../../shell/opening/shell-open-types'
import type { RuntimeFileOpenPosition } from '../../../file-access/runtime-editor-file-open'
import type { UncHostConfirmDecision } from '../../../file-access/unc-host'
import type {
  ForwardedUrlOpenRequest,
  ForwardedUrlOpenResult
} from '../../../workspace/ports/forwarded-url-open'

export type ShellApi = {
  /** Every OS open names the path's owner; main refuses anything not owned by this computer. */
  openPath: (path: string, ownerHostId: ExecutionHostId) => Promise<void>
  openInFileManager: (
    path: string,
    ownerHostId: ExecutionHostId
  ) => Promise<ShellOpenLocalPathResult>
  openInExternalEditor: (
    request: ShellOpenExternalEditorRequest
  ) => Promise<ShellOpenExternalEditorResult>
  openUrl: (url: string) => Promise<void>
  /** Desktop only: opens a forward's local URL, choosing 127.0.0.1 when another app holds [::1]. */
  openForwardedUrl?: (request: ForwardedUrlOpenRequest) => Promise<ForwardedUrlOpenResult>
  openFilePath: (
    path: string,
    ownerHostId: ExecutionHostId,
    location?: RuntimeFileOpenPosition
  ) => Promise<boolean>
  openFileUri: (uri: string, ownerHostId: ExecutionHostId) => Promise<ShellOpenFileResult>
  pathsExist?: (paths: string[]) => Promise<ShellPathExistence[]>
  /** `wakeWslDistro`: a click, a user act that may start a stopped WSL distro. */
  pathExists: (path: string, options?: { wakeWslDistro?: boolean }) => Promise<boolean>
  /** Desktop: ask before contacting an unprompted external Windows UNC host. */
  confirmUncHostAccess?: (host: string) => Promise<UncHostConfirmDecision>
  pickAttachment: () => Promise<string | null>
  pickAttachments: () => Promise<string[]>
  pickImage: () => Promise<string | null>
  pickRepoIconImage: () => Promise<RepoIconPickResult>
  pickAudio: () => Promise<string | null>
  pickDirectory: (args: { defaultPath?: string }) => Promise<string | null>
}
