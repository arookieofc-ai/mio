import { z } from 'zod'
import { languageServiceModes } from '../../editor/language-service-mode'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { FileOpen } from '../filesystem/files-target-params'
import type { OpenIdeaCompletion, OpenIdeaMarkup, OpenIdeaRange } from './openidea-params'
import {
  OpenIdeaChangeSignatureInput,
  type OpenIdeaMethodSignature
} from './openidea-change-signature'
import { OpenIdeaStructuralReplaceParams } from './openidea-structural'
import { OpenIdeaReplaceParams } from './openidea-replace'
import type { OpenIdeaLibrarySource } from './openidea-library-source'
import type {
  OpenIdeaEditStatus,
  OpenIdeaRenameFile,
  OpenIdeaRenamePreview,
  OpenIdeaTextEdit,
  OpenIdeaWorkspaceEditStep
} from './openidea-workspace-edit'
export type {
  OpenIdeaEditStatus,
  OpenIdeaRenameFile,
  OpenIdeaRenamePreview,
  OpenIdeaTextEdit,
  OpenIdeaWorkspaceEditStep
} from './openidea-workspace-edit'

export const MAX_OPENIDEA_SELECTION_OFFSETS = 16
export const MAX_OPENIDEA_REFERENCE_COUNTS = 4

export const OpenIdeaDocumentParams = lazyZodSchema(() => {
  const offset = z.number().int().nonnegative()
  const version = offset
  const handle = z.uuid()
  const position = z.object({ line: offset, col: offset })
  const range = z.object({ start: position, end: position })
  const direction = z.enum(['incoming', 'outgoing'])
  const draftPage = { handle, ticket: z.uuid(), draft: z.uuid(), offset }
  const resourcePreview = z.union([z.literal(true), z.literal('directories')]).optional()
  const historyRestore = { handle, ticket: z.uuid(), drafts: z.array(handle).max(4096) }
  return FileOpen.extend({
    mode: z.enum(languageServiceModes).optional(),
    operation: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('open'), text: z.string().max(1_000_000) }),
      z.object({ kind: z.literal('openDisk') }),
      z.object({
        kind: z.literal('edit'),
        handle,
        version,
        changes: z
          .array(z.object({ from: offset, to: offset, insert: z.string().max(1_000_000) }))
          .max(16384)
      }),
      z.object({
        kind: z.literal('complete'),
        handle,
        version,
        pos: position,
        trigger: z.string().max(4).nullable()
      }),
      z.object({
        kind: z.literal('resolveCompletion'),
        handle,
        version,
        list: offset,
        index: offset
      }),
      z.object({
        kind: z.literal('navigate'),
        handle,
        version,
        pos: position,
        action: z.enum([
          'definition',
          'declaration',
          'typeDefinition',
          'implementation',
          'references'
        ])
      }),
      z.object({ kind: z.literal('inlayHints'), handle, version, range }),
      z.object({ kind: z.literal('semanticTokens'), handle, version }),
      z.object({ kind: z.literal('documentHighlights'), handle, version, pos: position }),
      z.object({
        kind: z.literal('selectionRanges'),
        handle,
        version,
        offsets: z.array(offset.max(1_000_000)).min(1).max(MAX_OPENIDEA_SELECTION_OFFSETS)
      }),
      z.object({
        kind: z.literal('referenceCounts'),
        handle,
        version,
        positions: z.array(position).min(1).max(MAX_OPENIDEA_REFERENCE_COUNTS)
      }),
      z.object({ kind: z.literal('callHierarchy'), handle, version, pos: position, direction }),
      z.object({ kind: z.literal('inspectCalls'), pos: position, direction }),
      z.object({ kind: z.literal('typeHierarchy'), handle, version, pos: position, direction }),
      z.object({ kind: z.literal('inspectTypes'), pos: position, direction }),
      z.object({ kind: z.literal('hover'), handle, version, pos: position }),
      z.object({ kind: z.literal('signature'), handle, version, pos: position }),
      z.object({
        kind: z.literal('quickFixes'),
        handle,
        version,
        range,
        scope: z.literal('refactor').optional()
      }),
      z.object({
        kind: z.literal('format'),
        handle,
        version,
        range: range.nullable(),
        options: z.object({ tabSize: z.number().int().min(1).max(256), insertSpaces: z.boolean() })
      }),
      z.object({ kind: z.literal('organizeImports'), handle, version }),
      z.object({
        kind: z.literal('previewQuickFix'),
        handle,
        version,
        action: z.uuid(),
        resourcePreview
      }),
      z.object({
        kind: z.literal('previewReplace'),
        handle,
        version,
        request: OpenIdeaReplaceParams
      }),
      z.object({
        kind: z.literal('previewStructuralReplace'),
        handle,
        version,
        request: OpenIdeaStructuralReplaceParams
      }),
      z.object({ kind: z.literal('workspaceEditStatus'), handle, ticket: z.uuid() }),
      z.object({ kind: z.literal('undoWorkspaceEdit'), ...historyRestore }),
      z.object({ kind: z.literal('redoWorkspaceEdit'), ...historyRestore }),
      z.object({ kind: z.literal('prepareChangeSignature'), handle, version, pos: position }),
      z.object({
        kind: z.literal('previewChangeSignature'),
        handle,
        version,
        signature: OpenIdeaChangeSignatureInput,
        acceptWarnings: z.boolean()
      }),
      z.object({ kind: z.literal('prepareRename'), handle, version, pos: position }),
      z.object({
        kind: z.literal('previewRename'),
        handle,
        version,
        pos: position,
        newName: z.string().trim().min(1).max(4096),
        resourcePreview
      }),
      z.object({
        kind: z.enum(['applyRename', 'applyWorkspaceEdit']),
        handle,
        version,
        ticket: z.uuid(),
        drafts: z.array(handle).max(4096).optional(),
        retainHistory: z.literal(true).optional()
      }),
      z.object({ kind: z.literal('renameDraft'), ...draftPage }),
      z.object({ kind: z.literal('workspaceEditDraft'), ...draftPage }),
      z.object({ kind: z.literal('renameStatus'), handle, ticket: z.uuid() }),
      z.object({
        kind: z.literal('outline'),
        handle,
        version,
        background: z.literal(true).optional()
      }),
      z.object({ kind: z.literal('diagnostics'), handle, version }),
      z.object({ kind: z.literal('renew'), handle, drafts: z.array(handle).optional() }),
      z.object({ kind: z.literal('close'), handle })
    ])
  })
})

export type OpenIdeaDocumentOperation = z.infer<typeof OpenIdeaDocumentParams>['operation']
export type OpenIdeaDiagnostic = {
  range: OpenIdeaRange
  severity: 'error' | 'warning' | 'info' | 'hint'
  message: string
  source: string | null
  code: string | null
  deprecated?: boolean
  unnecessary?: boolean
}
export type OpenIdeaHover = { contents: OpenIdeaMarkup; range: OpenIdeaRange | null }
export type OpenIdeaSignatureHelp = {
  signatures: {
    label: string
    documentation: { value: string } | null
    parameters: [number, number][]
  }[]
  activeSignature: number
  activeParameter: number
}

export type OpenIdeaOutlineItem = {
  name: string
  detail: string | null
  kind: string
  range: OpenIdeaRange
  selection_range: OpenIdeaRange
  children: OpenIdeaOutlineItem[]
}
export type OpenIdeaLocation = {
  path: string
  range: OpenIdeaRange
  uri?: string | null
  library?: OpenIdeaLibrarySource
}
export type OpenIdeaNavigationAction = Extract<
  OpenIdeaDocumentOperation,
  { kind: 'navigate' }
>['action']
export type OpenIdeaQuickFix = {
  id: string
  title: string
  disabled: string | null
}
export type OpenIdeaInlayHint = {
  position: OpenIdeaRange['start']
  label: string
  kind: 'type' | 'parameter' | 'closingLabel' | 'other'
  paddingLeft: boolean
  paddingRight: boolean
  tooltip: string | null
}
export type OpenIdeaSemanticTokens = {
  /** Absolute UTF-16 [line, column, length, type index, modifier bits] in source order. */
  data: readonly number[]
  tokenTypes: readonly string[]
  tokenModifiers: readonly string[]
}
export type OpenIdeaDocumentHighlight = {
  range: OpenIdeaRange
  kind: 'text' | 'read' | 'write'
}
export type OpenIdeaHierarchyDirection = 'incoming' | 'outgoing'
export type OpenIdeaHierarchyItem = {
  name: string
  detail?: string | null
  path: string
  uri?: string | null
  selectionRange: OpenIdeaRange
  fromPath?: string | null
  fromRanges: OpenIdeaRange[]
}
export type OpenIdeaHierarchy = {
  root?: OpenIdeaHierarchyItem | null
  items: OpenIdeaHierarchyItem[]
  incomplete: string | null
}
export type OpenIdeaDocumentResult =
  | { kind: 'inlayHints'; hints: OpenIdeaInlayHint[] }
  | { kind: 'semanticTokens'; tokens: OpenIdeaSemanticTokens | null }
  | { kind: 'documentHighlights'; highlights: OpenIdeaDocumentHighlight[] }
  | { kind: 'selectionRanges'; ranges: OpenIdeaRange[] }
  | { kind: 'referenceCounts'; counts: (number | null)[] }
  | { kind: 'callHierarchy' | 'typeHierarchy'; hierarchy: OpenIdeaHierarchy }
  | { kind: 'quickFixes'; actions: OpenIdeaQuickFix[] }
  | { kind: 'textEdits'; edits: OpenIdeaTextEdit[] }
  | OpenIdeaEditStatus
  | { kind: 'changeSignatureForm'; signature: OpenIdeaMethodSignature }
  | { kind: 'changeSignatureWarnings'; messages: string[] }
  | { kind: 'renameRange'; range: OpenIdeaRange | null }
  | OpenIdeaRenamePreview
  | { kind: 'replaceNeedsTrust' }
  | {
      kind: 'replacePreview'
      ticket: string
      files: OpenIdeaRenameFile[]
      originals: Record<string, string[]>
    }
  | { kind: 'renameApplied' }
  | { kind: 'renameStatus'; applied: boolean }
  | { kind: 'renameDraft' | 'workspaceEditDraft'; text: string; remaining: boolean }
  | {
      kind: 'workspaceEditPreview'
      ticket: string
      files: OpenIdeaRenameFile[]
      hasCommand: boolean
      steps?: OpenIdeaWorkspaceEditStep[]
    }
  | { kind: 'outline'; items: OpenIdeaOutlineItem[] }
  | { kind: 'locations'; items: OpenIdeaLocation[]; incomplete: boolean }
  | { kind: 'hover'; hover: OpenIdeaHover | null }
  | { kind: 'signature'; help: OpenIdeaSignatureHelp | null }
  | { kind: 'opened'; handle: string; version: number }
  | { kind: 'updated'; version: number }
  | { kind: 'conflict'; version: number; text: string }
  | { kind: 'expired' | 'closed' | 'renewed' }
  | {
      kind: 'completion'
      list?: number
      items: OpenIdeaCompletion[]
      unavailable?: 'languageServer' | 'projectTrust'
    }
  | { kind: 'resolvedCompletion'; item: OpenIdeaCompletion | null }
  | { kind: 'diagnostics'; items: OpenIdeaDiagnostic[] }
