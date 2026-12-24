import { randomUUID } from 'node:crypto'
import {
  CancelInlineEdit,
  EditorInlineEdit
} from '../../../../../shared/rpc-contract/editor/editor-inline-edit'
import { inlineEditPrompt, parseInlineEdit } from '../../../../../shared/editor/editor-inline-edit'
import { generateWorkspaceText } from '../../../files/generate-workspace-text'
import { normalizeRuntimeRelativePath } from '../../../files/paths/runtime-relative-paths'
import { stripHiddenPromptCharacters } from '../../../../../shared/text/prompt-hidden-characters'
import { defineMethod, type RpcContext } from '../../core'
import { requireDesktopEditor, resolveOpenIdeaWorkspace } from './openidea-workspace'

const byRuntime = new WeakMap<RpcContext['runtime'], Map<string, AbortController>>()

function editKey(ctx: RpcContext, worktree: string, runId: string) {
  return JSON.stringify([requireDesktopEditor(ctx), worktree, runId])
}

export const EDITOR_INLINE_EDIT_METHODS = [
  defineMethod({
    name: 'editor.inlineEdit',
    permission: 'workspace',
    params: EditorInlineEdit,
    handler: async ({ worktree, runId, agent, expectedRoot, ...input }, ctx) => {
      const key = editKey(ctx, worktree, runId)
      const running = byRuntime.get(ctx.runtime) ?? new Map<string, AbortController>()
      byRuntime.set(ctx.runtime, running)
      if (running.has(key)) {
        throw new Error('Duplicate inline edit')
      }
      const controller = new AbortController()
      const signal = ctx.signal
        ? AbortSignal.any([controller.signal, ctx.signal])
        : controller.signal
      running.set(key, controller)
      try {
        const { root, wslDistro } = await resolveOpenIdeaWorkspace(ctx, worktree, expectedRoot)
        if (
          !normalizeRuntimeRelativePath(input.relativePath, root) ||
          [
            input.selection,
            input.instruction,
            input.relativePath,
            input.language,
            input.previousReplacement ?? '',
            ...Object.values(input.context ?? {})
          ].some((value) => stripHiddenPromptCharacters(value).removed)
        ) {
          throw new Error('Invalid editor selection or instruction')
        }
        signal.throwIfAborted()
        const output = await generateWorkspaceText(ctx.runtime, {
          agent,
          cwd: root,
          distro: wslDistro,
          operation: 'editor-inline',
          runId: randomUUID(),
          signal,
          prompt: inlineEditPrompt(input)
        })
        return { replacement: parseInlineEdit(output) }
      } finally {
        running.delete(key)
      }
    }
  }),
  defineMethod({
    name: 'editor.cancelInlineEdit',
    permission: 'workspace',
    params: CancelInlineEdit,
    handler: async ({ worktree, runId }, ctx) => {
      const key = editKey(ctx, worktree, runId)
      const job = byRuntime.get(ctx.runtime)?.get(key)
      if (!job) {
        return { canceled: false }
      }
      job.abort()
      return { canceled: true }
    }
  })
]
