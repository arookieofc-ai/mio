import { describe, expect, it } from 'vitest'
import {
  addressedBotWords,
  isQuietBotResult,
  quietBotAnswer,
  quietBotAnswerBlocks,
  quietBotResultText
} from './bot-quiet-result'

describe('punctuation-glued trailing NO_REPLY', () => {
  it('strips the marker while preserving sentence punctuation', () => {
    const cases: [string, string][] = [
      ['Done.NO_REPLY', 'Done.'],
      ['Done!NO_REPLY', 'Done!'],
      ['Ready?NO_REPLY', 'Ready?'],
      ['Wait...NO_REPLY', 'Wait...'],
      ['Done.**NO_REPLY**', 'Done.'],
      ['Done.NO_REPLYgm', 'Done.'],
      ['Updated `src/foo.ts`.NO_REPLY', 'Updated `src/foo.ts`.'],
      ['Done.NO_REPLY\nNO_REPLY', 'Done.'],
      ['Answer\n    Done.NO_REPLY', 'Answer\n    Done.'],
      ['```ts\nconst x = 1\n```\nDone.NO_REPLY', '```ts\nconst x = 1\n```\nDone.']
    ]
    for (const [message, expected] of cases) {
      expect(isQuietBotResult(message)).toBe(true)
      expect(quietBotResultText(message)).toBe(expected)
    }
    expect(addressedBotWords('Done.NO_REPLY')).toBe('Done.')
  })

  it('keeps quoted, code, identifier, and code-block text intact', () => {
    const kept = [
      'Check `foo.NO_REPLY`',
      'See "foo.NO_REPLY"',
      'See (foo.NO_REPLY)',
      'See **foo.NO_REPLY**',
      'See _foo.NO_REPLY_',
      'See a.b.NO_REPLY',
      'See foo_bar.NO_REPLY',
      'See src/foo.NO_REPLY',
      'See https://example.com/a.NO_REPLY',
      'See getBot().NO_REPLY',
      'Use obj?.NO_REPLY',
      'Check .NO_REPLY',
      'See foo.NO_REPLY.ts',
      'Done.NO_REPLY_TOKEN',
      'Done.NO_REPLY_',
      'Done.**NO_REPLY',
      '    Done.NO_REPLY',
      'Answer\n\n    Done.NO_REPLY',
      '```ts\nDone.NO_REPLY'
    ]
    for (const message of kept) {
      expect(isQuietBotResult(message)).toBe(false)
      expect(quietBotResultText(message)).toBe(message)
    }
  })

  it('holds glued partial markers only while streaming and keeps quoted partials', () => {
    const streaming = {
      botAnswer: true,
      streaming: true,
      inAutomationTurn: false,
      inActingTurn: false
    }
    for (const tail of ['NO_', 'NO_REPLY', '**NO_RE', '**NO_REPLY**']) {
      expect(quietBotAnswer(`Done.${tail}`, streaming).words).toBe('Done.')
    }
    expect(quietBotAnswer('Done.NO_REPLYgm', streaming).words).toBe('Done.')
    for (const text of ['Done.NO_RE\n', 'Done. NO_RE\r\n', 'Done.\nNO_RE\n  ']) {
      expect(quietBotAnswer(text, streaming).words).toBe(text)
    }
    expect(quietBotAnswer('Done.NO_REPLY\n', streaming).words).toBe('Done.')
    expect(quietBotAnswer('Done.\nNO_RE', streaming).words).toBe('Done.')
    for (const kept of ['Check `foo.NO_', 'See "foo.NO_', 'See (foo.NO_', 'Done.NO_REPLY_']) {
      expect(quietBotAnswer(kept, streaming).words).toBe(kept)
    }
  })

  it('treats glued marker blocks as quiet and strips only the marker', () => {
    const settled = {
      botAnswer: true,
      streaming: false,
      inAutomationTurn: false,
      inActingTurn: false
    }
    expect(quietBotAnswer('Done.NO_REPLY', settled)).toEqual({
      quiet: true,
      words: 'Done.',
      nothingToReport: false
    })
    expect(quietBotAnswer('See foo.bar.NO_REPLY', settled)).toEqual({
      quiet: false,
      words: 'See foo.bar.NO_REPLY',
      nothingToReport: false
    })
    expect(quietBotAnswerBlocks([{ type: 'text', text: 'Done.NO_REPLY' }], settled)).toEqual({
      blocks: [{ type: 'text', text: 'Done.' }],
      nothingToReport: false
    })
  })
})
