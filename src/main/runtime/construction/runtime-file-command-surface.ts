import { bindCommandMethods } from './bind-runtime-command-methods'
import type {
  RuntimeFileAccessSurface,
  RuntimeFileMutationsSurface,
  RuntimeFileReadsSurface,
  RuntimeFileSearchSurface
} from '../files/lazy-runtime-file-commands'
import type { RuntimeTerminalArtifacts } from '../terminal/artifacts/terminal-artifacts'
import type { RuntimeStagedFileSaves } from '../files/staged-file-save-commands'
import type { RuntimeFileWatches } from '../files/watch/file-watches'
import type { RuntimeTerminalPathResolver } from '../terminal/terminal-path-resolver'

const TERMINAL_ARTIFACT_METHODS = [
  'readTerminalArtifactFile',
  'readTerminalArtifactPreview',
  'statTerminalArtifact',
  'readTerminalArtifactChunk',
  'writeTerminalArtifactFile',
  'revokeTerminalFileGrantsForClient'
] as const

const FILE_WATCH_METHODS = ['readFileExplorerDir', 'watchFileExplorer'] as const

export type RuntimeFileCommandSurface = RuntimeFileSearchSurface &
  RuntimeFileAccessSurface &
  RuntimeFileReadsSurface &
  Pick<RuntimeTerminalPathResolver, 'resolveTerminalPath'> &
  Pick<RuntimeTerminalArtifacts, (typeof TERMINAL_ARTIFACT_METHODS)[number]> &
  Pick<RuntimeFileWatches, (typeof FILE_WATCH_METHODS)[number]> &
  RuntimeFileMutationsSurface & { readonly stagedFileSaves: RuntimeStagedFileSaves }

export function installRuntimeFileCommandSurface(
  target: RuntimeFileCommandSurface,
  fileSearch: RuntimeFileSearchSurface,
  terminalArtifacts: RuntimeTerminalArtifacts,
  fileAccess: RuntimeFileAccessSurface,
  fileReads: RuntimeFileReadsSurface,
  fileMutations: RuntimeFileMutationsSurface,
  stagedFileSaveCommands: RuntimeStagedFileSaves,
  fileWatches: RuntimeFileWatches,
  terminalPaths: RuntimeTerminalPathResolver
): void {
  Object.assign(
    target,
    fileSearch,
    fileAccess,
    fileReads,
    fileMutations,
    bindCommandMethods(terminalArtifacts, TERMINAL_ARTIFACT_METHODS),
    bindCommandMethods(fileWatches, FILE_WATCH_METHODS),
    bindCommandMethods(terminalPaths, ['resolveTerminalPath']),
    { stagedFileSaves: stagedFileSaveCommands }
  )
}
