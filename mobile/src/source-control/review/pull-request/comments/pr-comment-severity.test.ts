import { expect, it } from 'vitest'
import { prCommentSeverity, withoutSeverityLine } from './pr-comment-severity'

// Upstream verifies the markdown preview; Mio has no pr-comment-preview.ts, so these
// expectations assert the stripped source that preview would render.
it('strips only a bot severity badge line or leading severity label without dropping emphasized prose or titles', () => {
  expect(
    withoutSeverityLine('_⚠️ Potential issue_ | _🟠 Major_\n\nUse optional chaining here.')
  ).toBe('\n\nUse optional chaining here.')
  expect(
    withoutSeverityLine('_⚠️ Potential issue_ | _🟠 Major_\r\n\r\nUse optional chaining here.')
  ).toBe('\n\r\nUse optional chaining here.')
  expect(withoutSeverityLine('_⚠️ Potential issue_ | _🟠 Major_: Fix the handler.')).toBe(
    'Fix the handler.'
  )

  expect(withoutSeverityLine('**Major:** This affects the **majority** of callers.')).toBe(
    'This affects the **majority** of callers.'
  )
  expect(withoutSeverityLine('**Major:** Do not block the **critical** path.')).toBe(
    'Do not block the **critical** path.'
  )

  expect(
    withoutSeverityLine('**Major:** **Avoid mutating props in render**\n\nDetails about mutation.')
  ).toBe('**Avoid mutating props in render**\n\nDetails about mutation.')

  expect(
    withoutSeverityLine(
      '_🟠 Major_ — **Avoid mutating props in render**\n\n```suggestion\nconst next = { ...props }\n```'
    )
  ).toBe('**Avoid mutating props in render**\n\n```suggestion\nconst next = { ...props }\n```')

  expect(withoutSeverityLine('**Fix the _minor_ bug in parser**\n\nDetails about parser.')).toBe(
    '**Fix the _minor_ bug in parser**\n\nDetails about parser.'
  )
  expect(withoutSeverityLine('**Major**ity of callers fail.\n\nDetails.')).toBe(
    '**Major**ity of callers fail.\n\nDetails.'
  )

  expect(withoutSeverityLine('**Major:**\n\n```suggestion\nconst next = { ...props }\n```')).toBe(
    '\n\n```suggestion\nconst next = { ...props }\n```'
  )

  expect(withoutSeverityLine('_⚠️ Potential issue_ | _🟠 Major_')).toBe(
    '_⚠️ Potential issue_ | _🟠 Major_'
  )
  expect(prCommentSeverity('_⚠️ Potential issue_ | _🟠 Major_\n\nBody')).toBe('major')
  expect(prCommentSeverity('**Major**ity of callers fail.')).toBeNull()
})
