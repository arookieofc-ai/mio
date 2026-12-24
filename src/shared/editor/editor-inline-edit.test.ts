import { expect, it } from 'vitest'
import { parseInlineEdit } from './editor-inline-edit'

it('accepts only an explicit replacement, preserving deletion, indentation and final newline', () => {
  expect(parseInlineEdit('{"replacement":"  foo \\r\\n"}')).toBe('  foo \n')
  expect(parseInlineEdit('{"replacement":""}')).toBe('')
  for (const bad of [
    '',
    'explanation',
    '{"replacement":null}',
    '{"replacement":"a","path":"x"}',
    '{"replacement":"\\u0000"}',
    '{"replacement":"hidden\\u202E"}'
  ]) {
    expect(parseInlineEdit(bad)).toBeNull()
  }
})
