import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type {
  CodeReviewExcludedFile,
  CodeReviewExcludeReason
} from '../../shared/code-review/builtin-review-types'
import { orderWalkthroughPaths } from '../../shared/automations/change-risk-classification'
import { gitExecFileAsync } from '../git/command-runner/git-exec-file'

export type DiffReviewFile = {
  path: string
  numberedPatch: string
  changedLines: Set<number>
}

export type CollectedReviewScope = {
  selected: DiffReviewFile[]
  excluded: CodeReviewExcludedFile[]
  allChangedPaths: string[]
}

const LOCKFILE_RE =
  /(?:^|\/)(?:pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|uv\.lock|Gemfile\.lock|composer\.lock|go\.sum)$|\.lock$/i
const GENERATED_RE =
  /(?:^|\/)(?:dist|out|build|coverage)\/|\.(?:generated\.[^/]+|min\.(?:js|css)|map|snap|svg|png|jpe?g|gif|webp|ico|woff2?|ttf|pdf|zip|gz)$/i
const SECRET_RE =
  /(?:^|\/)(?:\.env(?:\.[^/]+)?|id_rsa(?:\.pub)?|id_ed25519(?:\.pub)?)$|\.(?:pem|key|p12|pfx|jks)$/i

const MAX_DIFF_BUFFER = 8 * 1024 * 1024
const MAX_UNTRACKED_FILES = 20
const MAX_UNTRACKED_BYTES = 32 * 1024
const MAX_FILE_PATCH_CHARS = 20_000
const DEFAULT_BATCH_CHAR_BUDGET = 26_000

function normalizeRepoPath(filePath: string): string {
  return filePath.trim().replace(/\\/g, '/').replace(/^\.\//, '')
}

export function classifyReviewExclusion(filePath: string): CodeReviewExcludeReason | null {
  const normalized = normalizeRepoPath(filePath)
  if (SECRET_RE.test(normalized)) {
    return 'secret'
  }
  if (LOCKFILE_RE.test(normalized)) {
    return 'lockfile'
  }
  if (GENERATED_RE.test(normalized)) {
    return 'generated'
  }
  return null
}

function parseSingleFileDiff(block: string): {
  path: string
  isBinary: boolean
  isDeleted: boolean
  numberedPatch: string
  changedLines: Set<number>
} | null {
  const lines = block.split(/\r?\n/)
  const header = lines[0] ?? ''
  const pathMatch = /^diff --git a\/(.+?) b\/(.+)$/.exec(header)
  if (!pathMatch?.[2]) {
    return null
  }
  const filePath = normalizeRepoPath(pathMatch[2].replace(/^"|"$/g, ''))
  const isDeleted = lines.some((line) =>
    line === '--- /dev/null' ? false : line === '+++ /dev/null'
  )
  const isBinary = lines.some(
    (line) => line.startsWith('Binary files ') || line === 'GIT binary patch'
  )
  const changedLines = new Set<number>()
  const annotated: string[] = []
  let newLine = 0
  let inHunk = false

  for (const line of lines) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line)
    if (hunk?.[1]) {
      newLine = Number(hunk[1])
      inHunk = true
      annotated.push(line)
      continue
    }
    if (!inHunk) {
      continue
    }
    if (line.startsWith('+')) {
      changedLines.add(newLine)
      annotated.push(`L${newLine}: ${line}`)
      newLine++
    } else if (line.startsWith('-')) {
      // Anchor deletions to the current new-file line so review findings stay addressable.
      if (newLine > 0) {
        changedLines.add(newLine)
      }
      annotated.push(`   : ${line}`)
    } else if (line.startsWith(' ')) {
      annotated.push(`L${newLine}: ${line}`)
      newLine++
    } else if (line.startsWith('\\')) {
      annotated.push(line)
    }
  }

  let numberedPatch = annotated.join('\n')
  if (numberedPatch.length > MAX_FILE_PATCH_CHARS) {
    numberedPatch = `${numberedPatch.slice(0, MAX_FILE_PATCH_CHARS)}\n... [truncated]`
  }
  return { path: filePath, isBinary, isDeleted, numberedPatch, changedLines }
}

/** Parse a unified git diff into deterministically selected files and explicit exclusions. */
export function parseUnifiedDiffScope(diffText: string): CollectedReviewScope {
  const selected: DiffReviewFile[] = []
  const excluded: CodeReviewExcludedFile[] = []
  const allChangedPaths: string[] = []

  const blocks = diffText
    .split(/^(?=diff --git )/m)
    .map((chunk) => chunk.trimEnd())
    .filter((chunk) => chunk.startsWith('diff --git '))

  for (const block of blocks) {
    const parsed = parseSingleFileDiff(block)
    if (!parsed) {
      continue
    }
    allChangedPaths.push(parsed.path)
    const staticReason = classifyReviewExclusion(parsed.path)
    if (staticReason) {
      excluded.push({ path: parsed.path, reason: staticReason })
      continue
    }
    if (parsed.isDeleted) {
      excluded.push({ path: parsed.path, reason: 'deleted' })
      continue
    }
    if (parsed.isBinary) {
      excluded.push({ path: parsed.path, reason: 'binary' })
      continue
    }
    if (parsed.changedLines.size === 0 || !parsed.numberedPatch.trim()) {
      excluded.push({ path: parsed.path, reason: 'empty-diff' })
      continue
    }
    selected.push({
      path: parsed.path,
      numberedPatch: parsed.numberedPatch,
      changedLines: parsed.changedLines
    })
  }

  const ordered = new Map(
    orderWalkthroughPaths(selected.map((file) => file.path)).map((p, i) => [p, i])
  )
  selected.sort((left, right) => (ordered.get(left.path) ?? 0) - (ordered.get(right.path) ?? 0))

  return { selected, excluded, allChangedPaths }
}

export function chunkReviewFiles(
  files: readonly DiffReviewFile[],
  maxCharsPerBatch = DEFAULT_BATCH_CHAR_BUDGET
): DiffReviewFile[][] {
  const batches: DiffReviewFile[][] = []
  let current: DiffReviewFile[] = []
  let currentChars = 0

  for (const file of files) {
    const size = file.numberedPatch.length + file.path.length + 32
    if (current.length > 0 && currentChars + size > maxCharsPerBatch) {
      batches.push(current)
      current = []
      currentChars = 0
    }
    current.push(file)
    currentChars += size
  }
  if (current.length > 0) {
    batches.push(current)
  }
  return batches
}

async function readUntrackedFileAsReviewDiff(
  workdir: string,
  relPath: string
): Promise<DiffReviewFile | CodeReviewExcludedFile | null> {
  const normalized = normalizeRepoPath(relPath)
  const staticReason = classifyReviewExclusion(normalized)
  if (staticReason) {
    return { path: normalized, reason: staticReason }
  }
  try {
    const raw = await readFile(path.join(workdir, normalized))
    if (raw.includes(0)) {
      return { path: normalized, reason: 'binary' }
    }
    const text = raw.subarray(0, MAX_UNTRACKED_BYTES).toString('utf8')
    const lines = text.split(/\r?\n/)
    if (lines.length === 0 || (lines.length === 1 && lines[0] === '')) {
      return { path: normalized, reason: 'empty-diff' }
    }
    const changedLines = new Set<number>()
    const numbered: string[] = [`@@ -0,0 +1,${lines.length} @@ (new file)`]
    for (let index = 0; index < lines.length; index++) {
      const lineNo = index + 1
      changedLines.add(lineNo)
      numbered.push(`L${lineNo}: +${lines[index]}`)
    }
    let numberedPatch = numbered.join('\n')
    if (numberedPatch.length > MAX_FILE_PATCH_CHARS) {
      numberedPatch = `${numberedPatch.slice(0, MAX_FILE_PATCH_CHARS)}\n... [truncated]`
    }
    return { path: normalized, numberedPatch, changedLines }
  } catch {
    return null
  }
}

export async function collectGitReviewScope(input: {
  workdir: string
  base?: string
  signal?: AbortSignal
}): Promise<CollectedReviewScope> {
  const { workdir, base, signal } = input
  const options = { cwd: workdir, signal, maxBuffer: MAX_DIFF_BUFFER }
  const diffArgs = base
    ? ['diff', '--unified=3', '--no-color', '--no-ext-diff', `${base}...HEAD`]
    : ['diff', '--unified=3', '--no-color', '--no-ext-diff', 'HEAD']

  let diffText = ''
  try {
    diffText = (await gitExecFileAsync(diffArgs, options)).stdout
  } catch {
    // Unborn HEAD (initial commit): fall back to working tree diff.
    if (!base) {
      diffText = (
        await gitExecFileAsync(['diff', '--unified=3', '--no-color', '--no-ext-diff'], options)
      ).stdout
    } else {
      throw new Error(`Could not diff against base "${base}".`)
    }
  }

  const scope = parseUnifiedDiffScope(diffText)
  if (base) {
    return scope
  }

  // Include untracked non-ignored files in workspace mode so brand-new code is also reviewed.
  try {
    const untrackedOut = (
      await gitExecFileAsync(['ls-files', '--others', '--exclude-standard', '-z'], options)
    ).stdout
    const untrackedPaths = untrackedOut
      .split('\0')
      .map(normalizeRepoPath)
      .filter(Boolean)
      .slice(0, MAX_UNTRACKED_FILES)
    const seen = new Set(scope.allChangedPaths)
    for (const relPath of untrackedPaths) {
      if (seen.has(relPath)) {
        continue
      }
      seen.add(relPath)
      scope.allChangedPaths.push(relPath)
      const item = await readUntrackedFileAsReviewDiff(workdir, relPath)
      if (!item) {
        continue
      }
      if ('reason' in item) {
        scope.excluded.push(item)
      } else {
        scope.selected.push(item)
      }
    }
  } catch {
    // Untracked listing is best-effort; tracked diff remains authoritative.
  }

  const ordered = new Map(
    orderWalkthroughPaths(scope.selected.map((file) => file.path)).map((p, i) => [p, i])
  )
  scope.selected.sort(
    (left, right) => (ordered.get(left.path) ?? 0) - (ordered.get(right.path) ?? 0)
  )
  return scope
}
