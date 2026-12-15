import type { Translate } from '@/i18n/use-translate'
import {
  SKILL_DESCRIPTION_MAX_CHARS,
  SKILL_TOKEN_HARD_LIMIT,
  SKILL_TOKEN_TARGET,
  type SkillQualityIssue,
  type SkillQualityReport
} from '../../../../../shared/skills/quality/skill-quality-validator'

export function formatSkillTokenCount(tokens: number): string {
  if (tokens >= 1000) {
    return `~${(tokens / 1000).toFixed(1)}k`
  }
  return `~${tokens}`
}

export function formatSkillQualityBadgeLabel(quality: SkillQualityReport, t: Translate): string {
  if (
    quality.issues.some(
      (issue) => issue.code === 'token-limit-exceeded' || issue.code === 'token-budget-high'
    )
  ) {
    return t('auto.components.skills.quality.tokensShort', '{{tokens}} tok', {
      tokens: formatSkillTokenCount(quality.estimatedTokens)
    })
  }
  return t('auto.components.skills.quality.issuesCount', '{{count}} check(s)', {
    count: quality.issues.length
  })
}

export function formatSkillQualityIssue(issue: SkillQualityIssue, t: Translate): string {
  switch (issue.code) {
    case 'token-limit-exceeded':
      return t(
        'auto.components.skills.quality.tokenLimitExceeded',
        'Estimated {{tokens}} tokens exceeds the {{limit}}-token limit; split into focused skills or reference files.',
        { tokens: issue.detail ?? '', limit: SKILL_TOKEN_HARD_LIMIT }
      )
    case 'token-budget-high':
      return t(
        'auto.components.skills.quality.tokenBudgetHigh',
        'Estimated {{tokens}} tokens is above the {{target}}-token target; consider trimming.',
        { tokens: issue.detail ?? '', target: SKILL_TOKEN_TARGET }
      )
    case 'missing-frontmatter':
      return t(
        'auto.components.skills.quality.missingFrontmatter',
        'Missing YAML frontmatter with name and description.'
      )
    case 'missing-name':
      return t('auto.components.skills.quality.missingName', 'Missing name field in frontmatter.')
    case 'name-directory-mismatch':
      return t(
        'auto.components.skills.quality.nameDirectoryMismatch',
        'Frontmatter name does not match folder name ({{detail}}).',
        { detail: issue.detail ?? '' }
      )
    case 'missing-description':
      return t(
        'auto.components.skills.quality.missingDescription',
        'Missing description field in frontmatter.'
      )
    case 'description-too-long':
      return t(
        'auto.components.skills.quality.descriptionTooLong',
        'Description length ({{chars}} chars) exceeds the {{limit}}-char limit.',
        { chars: issue.detail ?? '', limit: SKILL_DESCRIPTION_MAX_CHARS }
      )
    case 'vague-guidance':
      return t(
        'auto.components.skills.quality.vagueGuidance',
        'Contains vague guidance ("{{phrase}}"); replace with explicit executable steps.',
        { phrase: issue.detail ?? '' }
      )
    case 'broken-local-link':
      return t(
        'auto.components.skills.quality.brokenLocalLink',
        'Referenced local file not found: {{path}}',
        { path: issue.detail ?? '' }
      )
  }
}
