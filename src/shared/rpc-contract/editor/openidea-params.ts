import { z } from 'zod'
import { languageServiceModes } from '../../editor/language-service-mode'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { FileOpen, WorktreeSelector } from '../filesystem/files-target-params'

export const OpenIdeaCompletionParams = lazyZodSchema(() =>
  FileOpen.extend({
    mode: z.enum(languageServiceModes).optional(),
    text: z.string().max(1_000_000),
    pos: z.object({ line: z.number().int().nonnegative(), col: z.number().int().nonnegative() })
  })
)

export const OpenIdeaSymbolSearchParams = lazyZodSchema(() =>
  WorktreeSelector.extend({ query: z.string().trim().min(1).max(256) })
)

export type OpenIdeaProjectSymbol = {
  name: string
  kind: string
  container: string | null
  relativePath: string
  line: number
  column: number
}
export type OpenIdeaSymbolSearchResult = {
  symbols: OpenIdeaProjectSymbol[]
  indexing: boolean
  truncated: boolean
}

export type OpenIdeaPosition = { line: number; col: number }
export type OpenIdeaRange = { start: OpenIdeaPosition; end: OpenIdeaPosition }
export type OpenIdeaMarkup = { kind?: 'markdown' | 'plaintext'; value: string }
export type OpenIdeaCompletion = {
  label: string
  filterText?: string | null
  sortText?: string | null
  kind: string | null
  detail: string | null
  documentation: OpenIdeaMarkup | null
  insertText: string
  canResolve?: boolean
  isSnippet: boolean
  replaceRange: OpenIdeaRange | null
  replaceRangeTab?: OpenIdeaRange | null
  additionalEdits: { range: OpenIdeaRange; new_text: string }[]
}
