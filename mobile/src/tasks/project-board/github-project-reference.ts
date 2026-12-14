import {
  GITHUB_OWNER_NUMBER_SHORTHAND_RE,
  GITHUB_OWNER_SLUG_RE
} from '../../../../src/shared/github/repositories/owner-slug'
import type { GitHubProjectIdentity } from '../../../../src/shared/github/projects/project-identity'
import type { GitHubProjectSummary as SharedProjectSummary } from '../../../../src/shared/github/projects/project-types'

export type {
  GitHubProjectSettings,
  GitHubProjectViewSummary
} from '../../../../src/shared/github/projects/project-types'

export type GitHubProjectOwnerType = GitHubProjectIdentity['ownerType']

export type GitHubProjectSummary = Omit<SharedProjectSummary, 'source'> & { source: string }
export type GitHubProjectPartialFailure = { owner: string; message: string }

export type ParsedGitHubProjectInput = {
  owner: string
  number: number
  host?: string
  viewNumber?: number
}

const OWNER_RE = GITHUB_OWNER_SLUG_RE

function positiveInteger(value: string | undefined): number | null {
  if (!value || !/^\d+$/.test(value)) {
    return null
  }
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

export function parseGitHubProjectInput(input: string): ParsedGitHubProjectInput | null {
  const trimmed = input.trim()
  const short = GITHUB_OWNER_NUMBER_SHORTHAND_RE.exec(trimmed)
  if (short) {
    const number = positiveInteger(short[2])
    return number ? { owner: short[1]!, number } : null
  }

  try {
    const url = new URL(trimmed)
    if (
      (url.protocol !== 'https:' && url.protocol !== 'http:') ||
      url.username ||
      url.password ||
      !url.host
    ) {
      return null
    }
    const parts = url.pathname.split('/').filter(Boolean)
    const hasView = parts.length === 6 && parts[4] === 'views'
    if (
      (parts[0] !== 'orgs' && parts[0] !== 'users') ||
      !OWNER_RE.test(parts[1] ?? '') ||
      parts[2] !== 'projects' ||
      (parts.length !== 4 && !hasView)
    ) {
      return null
    }
    const number = positiveInteger(parts[3])
    const viewNumber = hasView ? positiveInteger(parts[5]) : null
    if (!number || (hasView && !viewNumber)) {
      return null
    }
    return {
      owner: parts[1]!,
      number,
      host: url.host.toLowerCase(),
      ...(viewNumber ? { viewNumber } : {})
    }
  } catch {
    return null
  }
}
