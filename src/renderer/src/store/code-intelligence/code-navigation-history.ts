import type { NavigationLocation } from './code-intelligence-types'
import type { OpenFile } from '../slices/editor/types/open-file'
import type { OpenFilePathRekey } from '../slices/editor/types/open-file-path-rekey'
import { normalizeDebugPathKey } from '../debug/debug-path-key'

export const MERGE_LINES = 4
const MAX_ENTRIES = 100

function sameFile(
  a: Omit<NavigationLocation, 'time'>,
  b: Omit<NavigationLocation, 'time'>
): boolean {
  return (
    a.workspace?.worktreeId === b.workspace?.worktreeId &&
    a.workspace?.root === b.workspace?.root &&
    a.workspace?.target.kind === b.workspace?.target.kind &&
    (a.workspace?.target.kind !== 'environment' ||
      (b.workspace?.target.kind === 'environment' &&
        a.workspace.target.environmentId === b.workspace.target.environmentId)) &&
    normalizeDebugPathKey(a.filePath) === normalizeDebugPathKey(b.filePath)
  )
}

function samePlace(
  a: Omit<NavigationLocation, 'time'>,
  b: Omit<NavigationLocation, 'time'>
): boolean {
  return sameFile(a, b) && Math.abs(a.line - b.line) < MERGE_LINES
}

/** Same-path files on two hosts are different files; twin workspaces share the worktree id. */
function onOpenFileHost(file: OpenFile, workspace: NavigationLocation['workspace']): boolean {
  const environmentId = file.runtimeEnvironmentId?.trim() || null
  if (!workspace) {
    return environmentId === null
  }
  return workspace.target.kind === 'environment'
    ? workspace.target.environmentId === environmentId
    : environmentId === null
}

/**
 * IntelliJ-style Back/Forward editor navigation stack (`Alt+Left` / `Alt+Right`).
 * Recording a jump pushes both the jump origin and destination while coalescing
 * nearby cursor locations within `MERGE_LINES` lines.
 */
export class CodeNavigationHistory {
  entries: NavigationLocation[] = []
  index = -1

  constructor(private readonly now: () => number = Date.now) {}

  get current(): NavigationLocation | null {
    return this.entries[this.index] ?? null
  }

  canGoBack(): boolean {
    return this.index > 0
  }

  canGoForward(): boolean {
    return this.index >= 0 && this.index < this.entries.length - 1
  }

  recordJump(
    origin: Omit<NavigationLocation, 'time'>,
    destination: Omit<NavigationLocation, 'time'>
  ): void {
    this.update(origin, false)
    this.update(destination, true)
  }

  update(loc: Omit<NavigationLocation, 'time'>, isJumpLanding: boolean): void {
    const entry: NavigationLocation = { ...loc, time: this.now() }
    const cur = this.current
    if (!cur) {
      this.entries = [entry]
      this.index = 0
      return
    }
    const switched = !sameFile(cur, loc)
    if (!switched && (!isJumpLanding || cur.line === loc.line)) {
      this.entries[this.index] = entry
      return
    }
    this.entries = this.entries.slice(0, this.index + 1)
    const prev = this.entries[this.index - 1]
    if (prev && samePlace(prev, cur)) {
      this.entries.splice(this.index - 1, 1)
    }
    this.entries.push(entry)
    if (this.entries.length > MAX_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_ENTRIES)
    }
    this.index = this.entries.length - 1
  }

  back(): NavigationLocation | null {
    if (!this.canGoBack()) {
      return null
    }
    this.index -= 1
    return this.current
  }

  forward(): NavigationLocation | null {
    if (!this.canGoForward()) {
      return null
    }
    this.index += 1
    return this.current
  }

  clear(): void {
    this.entries = []
    this.index = -1
  }

  rekeyOpenFiles(byId: ReadonlyMap<string, OpenFile>, rekeys: readonly OpenFilePathRekey[]): void {
    for (const rekey of rekeys) {
      const file = byId.get(rekey.oldFileId)
      if (file?.mode !== 'edit') {
        continue
      }
      for (const entry of this.entries) {
        if (
          entry.workspace?.worktreeId === file.worktreeId &&
          onOpenFileHost(file, entry.workspace) &&
          normalizeDebugPathKey(entry.filePath) === normalizeDebugPathKey(rekey.oldFilePath)
        ) {
          entry.filePath = rekey.newFilePath
        }
      }
    }
  }
}

export const codeNavigationHistory = new CodeNavigationHistory()
