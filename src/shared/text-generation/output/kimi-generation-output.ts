import { z } from 'zod'
import { parseJsonOrNull } from '../../json-stream/parse-json-or-null'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import {
  textGenerationFailure,
  type TextGenerationFailureFields
} from '../text-generation-failure-copy'
import type { GenerationOutputParse } from './opencode-generation-output'

const messageSchema = lazyZodSchema(() =>
  z.discriminatedUnion('role', [
    z
      .object({
        role: z.literal('assistant'),
        content: z.string().optional(),
        tool_calls: z
          .array(
            z.object({
              type: z.literal('function'),
              id: z.string(),
              function: z.object({ name: z.string(), arguments: z.string() })
            })
          )
          .optional()
      })
      .refine((message) => message.content !== undefined || (message.tool_calls?.length ?? 0) > 0),
    z.object({ role: z.literal('tool'), tool_call_id: z.string(), content: z.string() }),
    z.object({ role: z.literal('meta'), type: z.string() })
  ])
)

export function parseKimiGenerationOutput(stdout: string): GenerationOutputParse {
  let answer = ''
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) {
      continue
    }
    const parsed = messageSchema.safeParse(parseJsonOrNull(line))
    if (!parsed.success) {
      return { ok: false, ...textGenerationFailure('kimiUnreadableOutput') }
    }
    const message = parsed.data
    if (message.role === 'assistant') {
      // Tool narration invalidates any earlier hook or answer candidate.
      answer = message.tool_calls?.length ? '' : (message.content ?? '')
    }
  }
  return { ok: true, text: answer }
}

const failureSchema = lazyZodSchema(() => z.object({ type: z.literal('error'), code: z.string() }))

export function findKimiGenerationFailure(stdout: string): TextGenerationFailureFields | null {
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) {
      continue
    }
    try {
      const value: unknown = JSON.parse(line)
      const failure = failureSchema.safeParse(value)
      if (failure.success && failure.data.code === 'session.occupied') {
        return textGenerationFailure('kimiSessionOccupied')
      }
    } catch {
      // Failed stdout can contain partial records before the declared refusal.
    }
  }
  return null
}
