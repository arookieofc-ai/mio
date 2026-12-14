import { describe, expect, it } from 'vitest'
import { summarizeSkillMarkdown } from './skill-metadata'

function skillDescription(quotedDescription: string): string | null {
  return summarizeSkillMarkdown(
    ['---', 'name: quote-build', `description: ${quotedDescription}`, '---', ''].join('\n')
  ).description
}

describe('skill frontmatter', () => {
  it('reads the escapes inside a double-quoted description', () => {
    expect(skillDescription('"Say \\"build the quote,\\" or pass C:\\\\jobs."')).toBe(
      'Say "build the quote," or pass C:\\jobs.'
    )
  })

  it('reads the doubled apostrophe inside a single-quoted description', () => {
    expect(skillDescription("'Routes to that format''s skill.'")).toBe(
      "Routes to that format's skill."
    )
  })

  it('folds a description wrapped onto indented lines and still reads the next key', () => {
    for (const description of [
      'Show a chart inline\n  as an HTML page. Use when\n  a visual helps.',
      '"Show a chart inline\n  as an HTML page. Use when\n  a visual helps."'
    ]) {
      expect(
        summarizeSkillMarkdown(
          ['---', `description: ${description}`, 'name: wrapped', '---'].join('\n')
        )
      ).toEqual({
        name: 'wrapped',
        description: 'Show a chart inline as an HTML page. Use when a visual helps.'
      })
    }
  })

  it('ends a wrapped plain description at an inline comment but keeps # inside quotes', () => {
    expect(
      summarizeSkillMarkdown(
        [
          '---',
          'description: Show a chart inline',
          '  as an HTML page. # internal note',
          'name: wrapped',
          '---'
        ].join('\n')
      )
    ).toEqual({ name: 'wrapped', description: 'Show a chart inline as an HTML page.' })
    expect(skillDescription('"Show a chart inline\n  for issue #12 # not a comment"')).toBe(
      'Show a chart inline for issue #12 # not a comment'
    )
  })
})

describe('skill body fallback outside code fences', () => {
  it('skips backtick code blocks when extracting fallback name and description', () => {
    const markdown = [
      '```bash',
      '# Run staging deploy',
      'pnpm deploy:staging',
      '```',
      '',
      '# Deploy Helper',
      '',
      'Deploys the current branch to staging after running smoke tests.'
    ].join('\n')

    expect(summarizeSkillMarkdown(markdown)).toEqual({
      name: 'Deploy Helper',
      description: 'Deploys the current branch to staging after running smoke tests.'
    })
  })

  it('skips tilde code blocks when extracting fallback description', () => {
    const markdown = [
      '# Lint Check',
      '',
      '~~~sh',
      'pnpm lint',
      '~~~',
      '',
      'Runs the repository linter and reports formatting issues.'
    ].join('\n')

    expect(summarizeSkillMarkdown(markdown)).toEqual({
      name: 'Lint Check',
      description: 'Runs the repository linter and reports formatting issues.'
    })
  })

  it('returns null when the body only contains an unclosed code fence', () => {
    const markdown = ['```bash', '# Not a heading', 'pnpm test'].join('\n')

    expect(summarizeSkillMarkdown(markdown)).toEqual({
      name: null,
      description: null
    })
  })

  it('keeps the heading but no description when an unclosed fence follows it', () => {
    const markdown = ['# Release Notes', '', '```bash', 'Not a description.'].join('\n')

    expect(summarizeSkillMarkdown(markdown)).toEqual({
      name: 'Release Notes',
      description: null
    })
  })

  it('ends the fallback description at a list-nested fence indented four or more spaces', () => {
    const markdown = ['1. Run:', '    ```bash', '    pnpm x', '    ```', '', 'More.'].join('\n')

    expect(summarizeSkillMarkdown(markdown).description).toBe('1. Run:')
  })

  it('splits lone CR line endings when extracting the fallback heading', () => {
    expect(summarizeSkillMarkdown('# Title\rBody')).toEqual({ name: 'Title', description: 'Body' })
  })
})
