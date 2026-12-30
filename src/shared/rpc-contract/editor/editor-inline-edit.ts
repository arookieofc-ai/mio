import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import {
  MAX_EDITOR_SELECTION,
  MAX_EDITOR_INSTRUCTION,
  MAX_EDITOR_REPLACEMENT,
  MAX_EDITOR_SURROUNDING
} from '../../editor/editor-inline-edit'
import { WorktreeSelector } from '../filesystem/files-target-params'

export const CancelInlineEdit = lazyZodSchema(() => WorktreeSelector.extend({ runId: z.uuid() }))

export const EditorInlineEdit = lazyZodSchema(() =>
  CancelInlineEdit.extend({
    expectedRoot: z.string().min(1).max(32768),
    agent: z.enum(['codex', 'claude']),
    relativePath: z.string().min(1).max(32768),
    language: z.string().max(128),
    line: z.number().int().positive(),
    selection: z.string().min(1).max(MAX_EDITOR_SELECTION),
    context: z
      .strictObject({
        before: z.string().max(MAX_EDITOR_SURROUNDING),
        after: z.string().max(MAX_EDITOR_SURROUNDING),
        scope: z.string().max(MAX_EDITOR_SURROUNDING)
      })
      .optional(),
    previousReplacement: z.string().max(MAX_EDITOR_REPLACEMENT).optional(),
    instruction: z.string().trim().min(1).max(MAX_EDITOR_INSTRUCTION)
  })
)
