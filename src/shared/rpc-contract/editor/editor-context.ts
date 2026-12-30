import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { WorktreeSelector } from '../filesystem/files-target-params'
import { MAX_EDITOR_SELECTION } from '../../editor/editor-inline-edit'

export const EDITOR_CONTEXT_KINDS = ['selection', 'files', 'diagnostics'] as const
export const EDITOR_CONTEXT_WAIT_MS = 45_000
export const EDITOR_CONTEXT_FILE_LIMIT = 100
export const EDITOR_CONTEXT_PROBLEM_LIMIT = 50

export const EditorContextRequest = lazyZodSchema(() =>
  WorktreeSelector.extend({ scope: z.enum(EDITOR_CONTEXT_KINDS), mcpSession: z.uuid().optional() })
)

export const EditorContextConnect = lazyZodSchema(() =>
  WorktreeSelector.extend({ expectedRoot: z.string().min(1).max(32768) })
)

export const EditorContextFrame = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('ready') }),
    z.object({
      kind: z.literal('request'),
      id: z.uuid(),
      scope: z.enum(EDITOR_CONTEXT_KINDS),
      sessionId: z.uuid().optional(),
      via: z.enum(['local-cli', 'paired-cli'])
    }),
    z.object({ kind: z.literal('done'), id: z.uuid() })
  ])
)

export const EditorContextData = lazyZodSchema(() => {
  const position = z.number().int().positive()
  const file = z.strictObject({
    path: z
      .string()
      .min(1)
      .max(4096)
      .regex(/^(?![\\/]|[a-z]:|(?:.*[\\/])?\.\.(?:[\\/]|$))[^\r\n]+$/i),
    dirty: z.boolean(),
    language: z.string().max(128)
  })
  return z.discriminatedUnion('scope', [
    z.strictObject({
      scope: z.literal('files'),
      files: z.array(file).max(EDITOR_CONTEXT_FILE_LIMIT),
      truncated: z.boolean()
    }),
    z.strictObject({
      scope: z.literal('selection'),
      file,
      selection: z.strictObject({
        line: position,
        column: position,
        endLine: position,
        endColumn: position,
        text: z.string().min(1).max(MAX_EDITOR_SELECTION)
      })
    }),
    z.strictObject({
      scope: z.literal('diagnostics'),
      file,
      truncated: z.boolean(),
      diagnostics: z
        .array(
          z.strictObject({
            line: position,
            column: position,
            severity: z.enum(['error', 'warning', 'info', 'hint']),
            message: z.string().max(1000),
            source: z.string().max(128).optional()
          })
        )
        .max(EDITOR_CONTEXT_PROBLEM_LIMIT)
    })
  ])
})

export const EditorContextAnswer = lazyZodSchema(() =>
  WorktreeSelector.extend({ id: z.uuid(), data: EditorContextData.nullable() })
)

export type EditorContextScope = (typeof EDITOR_CONTEXT_KINDS)[number]
export type EditorContextEvent = z.infer<typeof EditorContextFrame>
export type EditorContextPayload = z.infer<typeof EditorContextData>
