import { describe, expect, it } from 'vitest'
import { extractSkillRelativeLinks, validateSkillMarkdown } from './skill-quality-validator'

describe('skill-quality-validator', () => {
  it('marks concise, well-formed skills as ok', () => {
    const markdown = [
      '---',
      'name: release-check',
      'description: Run deterministic verification before tagging a release.',
      '---',
      '',
      '# Release Check',
      '',
      '1. Run `pnpm test` and verify zero failures.',
      '2. Inspect [checklist](./checklist.md) and [CI docs](https://example.com/ci).'
    ].join('\n')

    expect(extractSkillRelativeLinks(markdown)).toEqual(['./checklist.md'])
    const report = validateSkillMarkdown(markdown, {
      directoryName: 'release-check',
      missingRelativeLinks: []
    })
    expect(report.status).toBe('ok')
    expect(report.issues).toEqual([])
    expect(report.estimatedTokens).toBeGreaterThan(20)
    expect(report.estimatedTokens).toBeLessThan(200)
  })

  it('flags token budget warnings above 1500 and errors above 2000', () => {
    const header = '---\nname: bulky\ndescription: Long skill.\n---\n'
    const warnSkill = `${header}${'step '.repeat(1300)}`
    const warnReport = validateSkillMarkdown(warnSkill, { directoryName: 'bulky' })
    expect(warnReport.status).toBe('warn')
    expect(warnReport.issues).toEqual([
      { code: 'token-budget-high', severity: 'warn', detail: String(warnReport.estimatedTokens) }
    ])

    const errorSkill = `${header}${'step '.repeat(1800)}`
    const errorReport = validateSkillMarkdown(errorSkill, { directoryName: 'bulky' })
    expect(errorReport.status).toBe('error')
    expect(errorReport.issues[0]?.code).toBe('token-limit-exceeded')
  })

  it('detects name/folder mismatch, oversized descriptions, vague filler, and broken links', () => {
    const markdown = [
      '---',
      'name: deploy-app',
      `description: ${'x'.repeat(1100)}`,
      '---',
      '',
      'Please be careful when editing config.',
      'See [missing](./missing-guide.md).',
      '```md',
      'be careful inside a code fence should be ignored',
      '```'
    ].join('\n')

    const report = validateSkillMarkdown(markdown, {
      directoryName: 'release-app',
      missingRelativeLinks: ['./missing-guide.md']
    })
    expect(report.status).toBe('error')
    expect(report.issues.map((issue) => issue.code)).toEqual([
      'name-directory-mismatch',
      'description-too-long',
      'vague-guidance',
      'broken-local-link'
    ])
  })
})
