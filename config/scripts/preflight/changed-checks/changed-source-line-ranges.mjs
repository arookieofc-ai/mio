import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { resolvePullRequestDiffBase } from '../../git/pr-diff-base/git-pull-request-diff-base.mjs'

export const SOURCE_FILE_PATTERN = /\.(?:[cm]?[jt]sx?)$/

export function parseAddedLineRanges(diff) {
  const ranges = []
  const hunkPattern = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/
  for (const line of diff.split(/\r?\n/)) {
    const match = hunkPattern.exec(line)
    if (!match) {
      continue
    }
    const start = Number.parseInt(match[1], 10)
    const count = match[2] === undefined ? 1 : Number.parseInt(match[2], 10)
    if (count > 0) {
      ranges.push({ start, end: start + count - 1 })
    }
  }
  return ranges
}

export function runGit(root, args, options = {}) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: options.encoding ?? 'utf8',
    maxBuffer: 64 * 1024 * 1024
  })
}

export function splitNullDelimited(output) {
  return output.split('\0').filter(Boolean)
}

export function isRootCodeQualityPath(file) {
  return !file.startsWith('cloud/')
}

function resolveBase(root, requestedBase) {
  for (const candidate of [
    requestedBase,
    process.env.MIO_CODE_QUALITY_BASE,
    'origin/main',
    'main'
  ]) {
    if (!candidate) {
      continue
    }
    const result = spawnSync('git', ['rev-parse', '--verify', `${candidate}^{commit}`], {
      cwd: root,
      stdio: 'ignore'
    })
    if (result.status === null) {
      throw result.error ?? new Error(`git rev-parse stopped on ${result.signal}`)
    }
    if (result.status === 0) {
      return candidate
    }
  }
  throw new Error('Pass the pull request base SHA or make origin/main available locally.')
}

function changedFilePatches(root, comparisonBase) {
  let output
  try {
    output = runGit(root, [
      'diff',
      '--raw',
      '-z',
      '--patch',
      '--find-renames',
      '--unified=0',
      '--no-color',
      '--no-ext-diff',
      '--submodule=short',
      comparisonBase,
      '--'
    ])
  } catch {
    return null
  }
  if (!output) {
    return []
  }
  const separator = output.indexOf('\0\0')
  if (separator === -1) {
    return null
  }
  const entries = splitNullDelimited(output.slice(0, separator))
  const patches = output
    .slice(separator + 2)
    .split(/^diff --git /m)
    .slice(1)
  const changes = []
  for (let index = 0; index < entries.length;) {
    const status = entries[index++].split(' ').at(-1)
    // A type change can emit multiple patches for one raw entry.
    if (!status || status === 'T' || status === 'U') {
      return null
    }
    const source = entries[index++]
    const file = /^[RC]/.test(status) ? entries[index++] : source
    changes.push({ status, source, file, patch: patches[changes.length] })
  }
  return changes.length === patches.length ? changes : null
}

function changedFilesWithoutPatches(root, comparisonBase) {
  const entries = splitNullDelimited(
    runGit(root, ['diff', '--name-status', '--find-renames', '-z', comparisonBase, '--'])
  )
  const changes = []
  for (let index = 0; index < entries.length;) {
    const status = entries[index++]
    const source = entries[index++]
    const file = /^[RC]/.test(status) ? entries[index++] : source
    changes.push({ status, source, file })
  }
  return changes
}

export function collectAddedLineRanges(
  root,
  requestedBase,
  { includePath = (file) => isRootCodeQualityPath(file) && SOURCE_FILE_PATTERN.test(file) } = {}
) {
  // PR checkout HEAD is the merge commit: first parent identifies base without shallow-clone missing payload ancestry.
  // Local branch tips still need merge-base to isolate their changes.
  const comparisonBase =
    resolvePullRequestDiffBase(root, null) ??
    runGit(root, ['merge-base', resolveBase(root, requestedBase), 'HEAD']).trim()
  const changes =
    changedFilePatches(root, comparisonBase) ?? changedFilesWithoutPatches(root, comparisonBase)
  const untrackedFiles = splitNullDelimited(
    runGit(root, ['ls-files', '--others', '--exclude-standard', '-z'])
  )
  const rangesByFile = new Map()
  const introducedFiles = new Set()

  for (const { status, source, file, patch } of changes) {
    if (status === 'A' || /^[RC]/.test(status)) {
      introducedFiles.add(file)
    }
    if (status === 'D' || !includePath(file) || !existsSync(path.join(root, file))) {
      continue
    }
    const previousPath = status.startsWith('R') && includePath(source) ? source : null
    const needsScopedDiff = /^[RC]/.test(status) && !previousPath
    const diff =
      patch !== undefined && !needsScopedDiff
        ? patch
        : runGit(root, [
            '--literal-pathspecs',
            'diff',
            '--find-renames',
            '--unified=0',
            '--no-color',
            comparisonBase,
            '--',
            ...(previousPath ? [previousPath, file] : [file])
          ])
    const ranges = parseAddedLineRanges(diff)
    if (ranges.length > 0) {
      rangesByFile.set(file, ranges)
    }
  }

  for (const file of untrackedFiles) {
    const absolutePath = path.join(root, file)
    introducedFiles.add(file)
    if (!includePath(file) || !existsSync(absolutePath)) {
      continue
    }
    const lineCount = readFileSync(absolutePath, 'utf8').split(/\r?\n/).length
    rangesByFile.set(file, [{ start: 1, end: lineCount }])
  }
  return { comparisonBase, rangesByFile, introducedFiles: [...introducedFiles].sort() }
}
