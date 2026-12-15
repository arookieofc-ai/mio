import { declaredSkillMetadata } from '../discovery/skill-metadata'

export const SKILL_TOKEN_TARGET = 1500
export const SKILL_TOKEN_HARD_LIMIT = 2000
export const SKILL_DESCRIPTION_MAX_CHARS = 1024

export type SkillQualitySeverity = 'error' | 'warn'

export type SkillQualityIssueCode =
  | 'token-limit-exceeded'
  | 'token-budget-high'
  | 'missing-frontmatter'
  | 'missing-name'
  | 'name-directory-mismatch'
  | 'missing-description'
  | 'description-too-long'
  | 'vague-guidance'
  | 'broken-local-link'

export type SkillQualityIssue = {
  code: SkillQualityIssueCode
  severity: SkillQualitySeverity
  detail?: string
}

export type SkillQualityReport = {
  estimatedTokens: number
  status: 'ok' | 'warn' | 'error'
  issues: SkillQualityIssue[]
}

const FRONTMATTER_BLOCK_RE = /^---\s*\n([\s\S]*?)\n---\s*(?:\n|$)/
const FENCED_CODE_BLOCK_RE = /```[\s\S]*?```/g
const CJK_CHAR_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/g
const VAGUE_PHRASE_RE =
  /\b(?:be careful|try your best|do a good job|make sure everything works|handle edge cases appropriately|write clean code)\b/i
const MARKDOWN_LINK_RE = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g

const EXTERNAL_LINK_PREFIXES = ['http://', 'https://', 'mailto:', 'file://', 'data:', '#']

function stripFencedCodeBlocks(markdown: string): string {
  return markdown.replace(FENCED_CODE_BLOCK_RE, '')
}

function normalizeSkillSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
}

export function estimateSkillTokens(markdown: string): number {
  const trimmed = markdown.trim()
  if (!trimmed) {
    return 0
  }
  const cjkMatches = trimmed.match(CJK_CHAR_RE)
  const cjkCount = cjkMatches ? cjkMatches.length : 0
  const nonCjkCount = trimmed.length - cjkCount
  return Math.ceil(cjkCount * 1.2 + nonCjkCount / 4)
}

export function extractSkillRelativeLinks(markdown: string): string[] {
  const prose = stripFencedCodeBlocks(
    markdown.replace(/^\uFEFF/, '').replace(FRONTMATTER_BLOCK_RE, '')
  )
  const links = new Set<string>()
  for (const match of prose.matchAll(MARKDOWN_LINK_RE)) {
    const rawTarget = (match[1] ?? '').trim().replace(/^<|>$/g, '')
    if (!rawTarget) {
      continue
    }
    const lower = rawTarget.toLowerCase()
    if (
      EXTERNAL_LINK_PREFIXES.some((prefix) => lower.startsWith(prefix)) ||
      rawTarget.startsWith('/')
    ) {
      continue
    }
    const withoutFragment = rawTarget.split(/[?#]/, 1)[0]?.trim() ?? ''
    if (!withoutFragment || withoutFragment.includes('://')) {
      continue
    }
    links.add(withoutFragment.replace(/\\/g, '/'))
  }
  return [...links]
}

export function validateSkillMarkdown(
  markdown: string,
  options?: {
    directoryName?: string
    missingRelativeLinks?: readonly string[]
  }
): SkillQualityReport {
  const normalized = markdown.replace(/^\uFEFF/, '')
  const estimatedTokens = estimateSkillTokens(normalized)
  const issues: SkillQualityIssue[] = []

  if (estimatedTokens > SKILL_TOKEN_HARD_LIMIT) {
    issues.push({
      code: 'token-limit-exceeded',
      severity: 'error',
      detail: `${estimatedTokens}`
    })
  } else if (estimatedTokens > SKILL_TOKEN_TARGET) {
    issues.push({
      code: 'token-budget-high',
      severity: 'warn',
      detail: `${estimatedTokens}`
    })
  }

  const frontmatterMatch = FRONTMATTER_BLOCK_RE.exec(normalized)
  if (!frontmatterMatch) {
    issues.push({ code: 'missing-frontmatter', severity: 'warn' })
  } else {
    const declared = declaredSkillMetadata(normalized)
    if (!declared) {
      const hasName = /^name:\s*\S/m.test(frontmatterMatch[1])
      const hasDescription = /^description:\s*\S/m.test(frontmatterMatch[1])
      if (!hasName) {
        issues.push({ code: 'missing-name', severity: 'warn' })
      }
      if (!hasDescription) {
        issues.push({ code: 'missing-description', severity: 'warn' })
      }
    } else {
      if (
        options?.directoryName &&
        normalizeSkillSlug(declared.name) !== normalizeSkillSlug(options.directoryName)
      ) {
        issues.push({
          code: 'name-directory-mismatch',
          severity: 'warn',
          detail: `${declared.name} != ${options.directoryName}`
        })
      }
      if (declared.description.length > SKILL_DESCRIPTION_MAX_CHARS) {
        issues.push({
          code: 'description-too-long',
          severity: 'error',
          detail: `${declared.description.length}`
        })
      }
    }
  }

  const bodyProse = stripFencedCodeBlocks(
    frontmatterMatch ? normalized.slice(frontmatterMatch[0].length) : normalized
  )
  const vagueMatch = VAGUE_PHRASE_RE.exec(bodyProse)
  if (vagueMatch) {
    issues.push({
      code: 'vague-guidance',
      severity: 'warn',
      detail: vagueMatch[0]
    })
  }

  for (const missingLink of (options?.missingRelativeLinks ?? []).slice(0, 5)) {
    issues.push({
      code: 'broken-local-link',
      severity: 'error',
      detail: missingLink
    })
  }

  const status = issues.some((issue) => issue.severity === 'error')
    ? 'error'
    : issues.length > 0
      ? 'warn'
      : 'ok'

  return { estimatedTokens, status, issues }
}
