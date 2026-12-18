import { REVIEW_POLICY_PATH } from '../../code-review/review-policy-path'

export const DEFAULT_PROTECTED_PATHS: readonly string[] = [
  '.orca/pipeline.json',
  REVIEW_POLICY_PATH,
  '.claude/hooks/**',
  '.claude/settings*.json',
  'scripts/check.sh'
]

function normalizeRepoPath(filePath: string): string {
  return filePath
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/')
}

function globToRegExp(pattern: string): RegExp {
  let regex = '^'
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i]
    if (char === '*' && pattern[i + 1] === '*') {
      if (pattern[i + 2] === '/') {
        regex += '(?:.+/)?'
        i += 2
      } else {
        regex += '.*'
        i += 1
      }
    } else if (char === '*') {
      regex += '[^/]*'
    } else if (char === '?') {
      regex += '[^/]'
    } else {
      regex += char.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    }
  }
  return new RegExp(`${regex}$`)
}

export function matchesProtectedPath(filePath: string, pattern: string): boolean {
  const path = normalizeRepoPath(filePath)
  const glob = normalizeRepoPath(pattern)
  if (!path || !glob) {
    return false
  }
  return glob.endsWith('/') ? path.startsWith(glob) : globToRegExp(glob).test(path)
}

export function findProtectedPathViolations(
  changedFiles: readonly string[],
  protectedPatterns: readonly string[] = DEFAULT_PROTECTED_PATHS
): string[] {
  const violations = new Set<string>()
  for (const file of changedFiles) {
    const path = normalizeRepoPath(file)
    if (path && protectedPatterns.some((pattern) => matchesProtectedPath(path, pattern))) {
      violations.add(path)
    }
  }
  return [...violations]
}
