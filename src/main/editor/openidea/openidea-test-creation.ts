import { createHash } from 'node:crypto'
import { lstat, stat } from 'node:fs/promises'
import { isAbsolute, join, posix } from 'node:path'
import type { OpenIdeaTestCreation } from '../../../shared/rpc-contract/editor/openidea-test-navigation'
import {
  testCounterpartFileNames,
  type TestCounterpartName
} from '../../../shared/editor/test-counterpart-names'
import { isENOENT } from '../../filesystem/local-file-io/filesystem-path-containment'
import { isWindowsReservedDeviceName } from '../../filesystem/windows-entry-name'
import { windowsFsPath } from '../../wsl/filesystem/wsl-unc-drive-fs-path'
import { mirroredTestDirectory, testScaffold, type TestProjectRoot } from './openidea-test-scaffold'
import type { startOpenIdeaServer } from './openidea-server'

export function testCreationDestination(root: string, relativePath: string): string {
  const segments = relativePath.split('/')
  if (
    segments.some(
      (part) =>
        !part ||
        part === '.' ||
        part === '..' ||
        part.toLowerCase() === '.git' ||
        /[\\:]/u.test(part) ||
        part.includes('\0') ||
        isWindowsReservedDeviceName(part) ||
        (process.platform === 'win32' && /[. ]$/u.test(part))
    ) ||
    isAbsolute(relativePath)
  ) {
    throw new Error('The proposed test path is outside the editable project.')
  }
  return join(root, ...segments)
}

async function isVacantTestPath(root: string, relativePath: string): Promise<boolean> {
  testCreationDestination(root, relativePath)
  const parts = relativePath.split('/')
  let path = root
  for (const [index, part] of parts.entries()) {
    path = join(path, part)
    const entry = await lstat(windowsFsPath(path)).catch((error: unknown) => {
      if (isENOENT(error)) {
        return null
      }
      throw error
    })
    if (!entry) {
      return true
    }
    if (index === parts.length - 1 || !entry.isDirectory() || entry.isSymbolicLink()) {
      return false
    }
  }
  return false
}

export async function proposeOpenIdeaTest(input: {
  server: ReturnType<typeof startOpenIdeaServer>
  root: string
  file: string
  source: string
  name: TestCounterpartName
  sourceScope: TestProjectRoot | undefined
  roots: readonly TestProjectRoot[]
  caller: string
  workspaceId: string
}): Promise<OpenIdeaTestCreation | undefined> {
  const { server, root, file, source, name, sourceScope, roots, caller, workspaceId } = input
  if (sourceScope?.kind === 'excluded' || (name.family === 'go' && /^[_.]/u.test(name.stem))) {
    return undefined
  }
  const rootIdentity = await stat(windowsFsPath(root), { bigint: true })
  const sourceIdentity = await stat(windowsFsPath(file), { bigint: true })
  const scaffold = await testScaffold(server, root, file, name)
  if (!scaffold) {
    return undefined
  }
  const directory =
    name.family === 'go'
      ? posix.dirname(source)
      : mirroredTestDirectory(source, sourceScope, roots, scaffold.runnerDirectory)
  const relativePath = posix.join(directory, testCounterpartFileNames(name, 'test')[0])
  if (
    roots.some(
      (folder) =>
        folder.kind === 'excluded' && (!folder.path || relativePath.startsWith(`${folder.path}/`))
    ) ||
    !(await isVacantTestPath(root, relativePath))
  ) {
    return undefined
  }
  const { content } = scaffold
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify([
        caller,
        workspaceId,
        root,
        rootIdentity.dev.toString(),
        rootIdentity.ino.toString(),
        source,
        sourceIdentity.ino.toString(),
        sourceIdentity.mtimeNs.toString(),
        sourceIdentity.size.toString(),
        relativePath,
        content
      ])
    )
    .digest('hex')
  return { relativePath, content, fingerprint }
}
