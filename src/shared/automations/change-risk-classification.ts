import type { BugfixRisk, BugfixRiskFinding } from './bugfix-risk'

const PROTECTED_SEGMENT =
  /(?:^|[/._-])(?:auth|authentication|authorization|permissions?|security|billing|payments?|migrations?|deploy(?:ment)?s?|releases?)(?:$|[/._-])/i
const PROTECTED_METADATA =
  /^(?:\.github\/|\.mio\/|\.gitlab-ci\.yml$|pipeline\.yaml$)|(?:^|\/)(?:jenkinsfile|package-lock\.json|pnpm-lock\.yaml|npm-shrinkwrap\.json)$|\.lock(?:b)?$/i
const DOC_FILE = /\.(?:md|rst|adoc)$/i
const CONTRACT_PATH =
  /(?:^|[/._-])(?:types?|schemas?|contracts?|protocols?|interfaces?|migrations?|api)(?:$|[/._-])|\.d\.ts$|\.sql$/i
const TEST_PATH = /(?:^|\/)(?:__tests__|tests?)\/|\.(?:test|spec)\.[^/]+$/i

function normalizeRepoPath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '')
}

export function isProtectedChangePath(
  filePath: string,
  isCustomProtected?: (normalizedPath: string) => boolean
): boolean {
  const normalized = normalizeRepoPath(filePath)
  return (
    PROTECTED_METADATA.test(normalized) ||
    PROTECTED_SEGMENT.test(normalized) ||
    Boolean(isCustomProtected?.(normalized))
  )
}

export function isDocChangePath(filePath: string): boolean {
  return DOC_FILE.test(normalizeRepoPath(filePath))
}

export function classifyChangedPathsRisk(
  paths: readonly string[],
  isCustomProtected?: (normalizedPath: string) => boolean
): BugfixRisk {
  const normalizedPaths = paths.map(normalizeRepoPath).filter(Boolean)
  const fileCount = normalizedPaths.length
  let docsOnly = fileCount > 0
  let reviewCount = 0
  const findings: BugfixRiskFinding[] = []

  for (const path of normalizedPaths) {
    if (isProtectedChangePath(path, isCustomProtected)) {
      reviewCount++
      if (findings.length < 8) {
        findings.push({ path, reason: 'protected-path' })
      }
    }
    docsOnly &&= isDocChangePath(path)
  }

  return reviewCount > 0
    ? { level: 'L2', fileCount, reviewCount, findings }
    : { level: docsOnly ? 'L0' : 'L1', fileCount }
}

function walkthroughBucket(filePath: string): number {
  const normalized = normalizeRepoPath(filePath)
  if (isProtectedChangePath(normalized)) {
    return 0
  }
  if (CONTRACT_PATH.test(normalized) && !TEST_PATH.test(normalized)) {
    return 1
  }
  if (TEST_PATH.test(normalized)) {
    return 3
  }
  if (isDocChangePath(normalized)) {
    return 4
  }
  return 2
}

/** Order changed files for human review: protected/high-stakes -> contracts/types -> implementation -> tests -> docs. */
export function orderWalkthroughPaths(paths: readonly string[]): string[] {
  return [...new Set(paths.map(normalizeRepoPath).filter(Boolean))].sort((left, right) => {
    const bucketDiff = walkthroughBucket(left) - walkthroughBucket(right)
    return bucketDiff !== 0 ? bucketDiff : left.localeCompare(right)
  })
}
