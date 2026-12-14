import { normalizeRuntimePathForComparison } from '../../../shared/file-access/cross-platform-path'
import type { WorkspaceCopyKind } from '../../filesystem/local-file-io/copy-workspace-entry'
import { assertRuntimeFileMutationExpectation } from './file-mutation-expectation'
import { formatEditorText } from '../../editor/format-editor-text'
import {
  requireLocalRuntimeFileRoute,
  requireRuntimeFileProvider,
  resolveFileExplorerPaths,
  runtimeFileRouteForTarget
} from './file-target'
import type { RuntimeFileCommandHost } from './file-command-host'
import { resolveRuntimeAuthorizedPath } from './chat-scratch-file-root'
import { constants, copyFile, mkdir, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { FileBytesWritePrecondition } from '../../../shared/file-write/file-bytes-write'
import { replaceLocalFileBytesIfUnchanged } from '../../filesystem/local-file-io/local-disk-bytes-replace'
import { assertWindowsUsableNewPath } from '../../filesystem/windows-entry-name'
import type {
  FileWriteDiskPrecondition,
  FileWriteResult
} from '../../../shared/file-write/file-write-disk-precondition'

type RuntimeFileMutationHost = Pick<
  RuntimeFileCommandHost,
  'requireStore' | 'resolveRuntimeFileTarget'
>

type RuntimeFileMutationExpectationArgs = [
  expectedSshConnectionGeneration?: number,
  expectedSshTargetId?: string,
  expectedExecutionHostId?: string
]

export class RuntimeFileMutations {
  constructor(private readonly host: RuntimeFileMutationHost) {}

  private async resolveExpectedPaths(
    worktreeSelector: string,
    relativePaths: readonly string[],
    ...[
      expectedSshConnectionGeneration,
      expectedSshTargetId,
      expectedExecutionHostId
    ]: RuntimeFileMutationExpectationArgs
  ) {
    const targets = await resolveFileExplorerPaths(this.host, worktreeSelector, relativePaths)
    assertRuntimeFileMutationExpectation(
      targets[0].executionHostId,
      expectedExecutionHostId,
      expectedSshTargetId,
      expectedSshConnectionGeneration
    )
    return targets
  }

  private async resolveExpectedPath(
    worktreeSelector: string,
    relativePath: string,
    ...expectation: RuntimeFileMutationExpectationArgs
  ) {
    const [target] = await this.resolveExpectedPaths(
      worktreeSelector,
      [relativePath],
      ...expectation
    )
    return target
  }

  async formatFileExplorerText(
    worktreeSelector: string,
    relativePath: string,
    text: string,
    ...expectation: RuntimeFileMutationExpectationArgs
  ) {
    const target = await this.resolveExpectedPath(worktreeSelector, relativePath, ...expectation)
    return formatEditorText(this.host.requireStore(), target, text, () => {
      if (runtimeFileRouteForTarget(target).kind !== 'local') {
        throw new Error('Format on Save does not support SSH-hosted files yet.')
      }
    })
  }

  async writeFileExplorerFile(
    worktreeSelector: string,
    relativePath: string,
    content: string,
    expectedSshConnectionGeneration?: number,
    expectedSshTargetId?: string,
    expectedExecutionHostId?: string,
    diskPrecondition?: FileWriteDiskPrecondition
  ): Promise<FileWriteResult> {
    const target = await this.resolveExpectedPath(
      worktreeSelector,
      relativePath,
      expectedSshConnectionGeneration,
      expectedSshTargetId,
      expectedExecutionHostId
    )
    return requireRuntimeFileProvider(target, this.host).writeFileWithDiskPrecondition(
      target.path,
      content,
      diskPrecondition
    )
  }

  async writeFileExplorerFileBase64(
    worktreeSelector: string,
    relativePath: string,
    contentBase64: string,
    ...expectation: RuntimeFileMutationExpectationArgs
  ): Promise<{ ok: true }> {
    const target = await this.resolveExpectedPath(worktreeSelector, relativePath, ...expectation)
    await requireRuntimeFileProvider(target, this.host).writeFileBase64(target.path, contentBase64)
    return { ok: true }
  }

  async writeFileExplorerFileBase64Chunk(
    worktreeSelector: string,
    relativePath: string,
    contentBase64: string,
    append: boolean,
    ...expectation: RuntimeFileMutationExpectationArgs
  ): Promise<{ ok: true }> {
    const target = await this.resolveExpectedPath(worktreeSelector, relativePath, ...expectation)
    await requireRuntimeFileProvider(target, this.host).writeFileBase64Chunk(
      target.path,
      contentBase64,
      append
    )
    return { ok: true }
  }

  async createFileExplorerFile(
    worktreeSelector: string,
    relativePath: string,
    ...expectation: RuntimeFileMutationExpectationArgs
  ): Promise<{ ok: true }> {
    const target = await this.resolveExpectedPath(worktreeSelector, relativePath, ...expectation)
    await requireRuntimeFileProvider(target, this.host).createFile(target.path)
    return { ok: true }
  }

  async createFileExplorerDir(
    worktreeSelector: string,
    relativePath: string,
    ...expectation: RuntimeFileMutationExpectationArgs
  ): Promise<{ ok: true }> {
    const target = await this.resolveExpectedPath(worktreeSelector, relativePath, ...expectation)
    await requireRuntimeFileProvider(target, this.host).createDir(target.path)
    return { ok: true }
  }

  async createFileExplorerDirNoClobber(
    worktreeSelector: string,
    relativePath: string,
    ...expectation: RuntimeFileMutationExpectationArgs
  ): Promise<{ ok: true }> {
    const target = await this.resolveExpectedPath(worktreeSelector, relativePath, ...expectation)
    await requireRuntimeFileProvider(target, this.host).createDirNoClobber(target.path)
    return { ok: true }
  }

  async commitFileExplorerUpload(
    worktreeSelector: string,
    tempRelativePath: string,
    finalRelativePath: string,
    ...expectation: RuntimeFileMutationExpectationArgs
  ): Promise<{ ok: true }> {
    const [tempTarget, finalTarget] = await this.resolveExpectedPaths(
      worktreeSelector,
      [tempRelativePath, finalRelativePath],
      ...expectation
    )
    requireLocalRuntimeFileRoute(tempTarget)
    // Commit resolved temp/final paths, not symlink-preserving spellings.
    const store = this.host.requireStore()
    const tempPath = await resolveRuntimeAuthorizedPath(tempTarget.path, store)
    const finalPath = await resolveRuntimeAuthorizedPath(finalTarget.path, store)
    await assertWindowsUsableNewPath(finalPath)
    await mkdir(dirname(finalPath), { recursive: true })
    await copyFile(tempPath, finalPath, constants.COPYFILE_EXCL)
    await rm(tempPath, { force: true })
    return { ok: true }
  }

  /** Atomically replaces a file with an uploaded temp file unless its bytes changed meanwhile. */
  async replaceFileExplorerFileWithUpload(
    worktreeSelector: string,
    tempRelativePath: string,
    finalRelativePath: string,
    precondition: FileBytesWritePrecondition,
    ...expectation: RuntimeFileMutationExpectationArgs
  ): Promise<FileWriteResult> {
    const [tempTarget, finalTarget] = await this.resolveExpectedPaths(
      worktreeSelector,
      [tempRelativePath, finalRelativePath],
      ...expectation
    )
    requireLocalRuntimeFileRoute(tempTarget)
    const store = this.host.requireStore()
    const tempPath = await resolveRuntimeAuthorizedPath(tempTarget.path, store)
    const finalPath = await resolveRuntimeAuthorizedPath(finalTarget.path, store)
    try {
      return await replaceLocalFileBytesIfUnchanged(
        finalPath,
        (replacement) => copyFile(tempPath, replacement),
        precondition
      )
    } finally {
      await rm(tempPath, { force: true })
    }
  }

  async renameFileExplorerPath(
    worktreeSelector: string,
    oldRelativePath: string,
    newRelativePath: string,
    ...expectation: RuntimeFileMutationExpectationArgs
  ): Promise<{ ok: true }> {
    const [oldTarget, newTarget] = await this.resolveExpectedPaths(
      worktreeSelector,
      [oldRelativePath, newRelativePath],
      ...expectation
    )
    await requireRuntimeFileProvider(oldTarget, this.host).renameNoClobber(
      oldTarget.path,
      newTarget.path
    )
    return { ok: true }
  }

  async copyFileExplorerPath(
    worktreeSelector: string,
    sourceRelativePath: string,
    destinationRelativePath: string,
    expectedSshConnectionGeneration?: number,
    expectedSshTargetId?: string,
    expectedExecutionHostId?: string,
    entry?: { expectedRoot: string; kind: WorkspaceCopyKind }
  ): Promise<{ ok: true }> {
    const [sourceTarget, destinationTarget] = await this.resolveExpectedPaths(
      worktreeSelector,
      [sourceRelativePath, destinationRelativePath],
      expectedSshConnectionGeneration,
      expectedSshTargetId,
      expectedExecutionHostId
    )
    if (
      entry &&
      normalizeRuntimePathForComparison(entry.expectedRoot) !==
        normalizeRuntimePathForComparison(sourceTarget.worktree.path)
    ) {
      throw new Error('The workspace folder changed. Open the current workspace and try again.')
    }
    await requireRuntimeFileProvider(sourceTarget, this.host).copy(
      sourceTarget.path,
      destinationTarget.path,
      entry && { root: sourceTarget.worktree.path, kind: entry.kind }
    )
    return { ok: true }
  }

  async deleteFileExplorerPath(
    worktreeSelector: string,
    relativePath: string,
    recursive?: boolean,
    ...expectation: RuntimeFileMutationExpectationArgs
  ): Promise<{ ok: true }> {
    const target = await this.resolveExpectedPath(worktreeSelector, relativePath, ...expectation)
    // Remote runtimes have no client Trash; callers confirm this permanent delete.
    await requireRuntimeFileProvider(target, this.host).deletePath(target.path, recursive)
    return { ok: true }
  }
}
