import { PATH_EXISTENCE_BATCH_MAX } from '../../file-access/path-existence-batch'
import { FILE_READ_DIR_MAX_PAGE_ENTRIES } from '../../file-listing/file-dir-page'
import { DIR_ENTRY_ORDERS } from '../../file-listing/file-name-sort'
import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { QUICK_OPEN_REMOTE_QUERY_MAX_CODE_UNITS } from '../../quick-open/quick-open-path-search'
import { RUNTIME_NAVIGATION_TARGETS } from '../../remote-runtime/session-graph/runtime-navigation'
import { FileOpen, WorktreeSelector } from './files-target-params'
import { requiredString } from '../rpc-param-primitives'

export const FilePathsExist = lazyZodSchema(() =>
  WorktreeSelector.extend({
    relativePaths: z.array(z.string()).max(PATH_EXISTENCE_BATCH_MAX)
  })
)

export const FilePathSearch = lazyZodSchema(() =>
  WorktreeSelector.extend({
    allowLegacyIncludeIgnored: z.boolean().optional(),
    includeIgnored: z.boolean().optional(),
    followSymlinks: z.boolean().optional(),
    query: z.string().max(QUICK_OPEN_REMOTE_QUERY_MAX_CODE_UNITS).default(''),
    limit: z.number().int().positive().max(32).default(16),
    excludePaths: z.array(z.string()).optional(),
    mode: z.literal('quick-open').optional()
  })
)

export const ChatImageRead = lazyZodSchema(() =>
  WorktreeSelector.extend({ path: z.string().min(1).max(4096) })
)

export const ResolveTerminalPath = lazyZodSchema(() =>
  WorktreeSelector.extend({
    pathText: requiredString('Missing path text'),
    terminal: z
      .unknown()
      .transform((v) => (typeof v === 'string' && v.length > 0 ? v : null))
      .nullable()
      .optional(),
    cwd: z
      .unknown()
      .transform((v) => (typeof v === 'string' && v.length > 0 ? v : null))
      .nullable()
      .optional(),
    crossWorkspace: z
      .unknown()
      .transform((v) => v === true)
      .optional(),
    nativeChatContext: z
      .object({
        tabId: z.string().min(1),
        sessionId: z.string().min(1)
      })
      .optional()
  })
)

// Why: only 'host'/'all' move the desktop; absent `navigation` (phones, older CLIs) opens like 'caller' (#33052).
const FileOpenTarget = lazyZodSchema(() =>
  FileOpen.extend({
    navigation: z.enum(RUNTIME_NAVIGATION_TARGETS).optional()
  })
)

export const FileOpenTab = lazyZodSchema(() =>
  FileOpenTarget.extend({
    line: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
    column: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional()
  }).refine((params) => params.column === undefined || params.line !== undefined, {
    message: 'column requires line',
    path: ['column']
  })
)

export const FileOpenDiff = lazyZodSchema(() =>
  FileOpenTarget.extend({
    staged: z.boolean().optional(),
    oldPath: z.string().optional()
  })
)

export const DocPreviewFileRead = lazyZodSchema(() =>
  FileOpen.extend({
    entryRelativePath: z.string().min(1),
    implicitRootRelativePath: z.string().nullable(),
    authorizedRootRelativePaths: z.array(z.string())
  })
)

export const FileTreePath = lazyZodSchema(() =>
  WorktreeSelector.extend({
    followSymlinks: z.boolean().optional(),
    relativePath: z
      .unknown()
      .transform((v) => (typeof v === 'string' ? v : ''))
      .pipe(z.string())
  })
)

/** Paging or a requested order returns a `DirEntryPage`; otherwise the reply is a bare entry array. */
export const FileDirRead = lazyZodSchema(() =>
  FileTreePath.extend({
    after: z
      .object({
        name: z.string().min(1).max(4096),
        isDirectory: z.boolean(),
        modifiedAtMs: z.number().int().optional()
      })
      .optional(),
    includeModifiedTime: z.boolean().optional(),
    order: z.enum(DIR_ENTRY_ORDERS).optional(),
    limit: z.number().int().positive().max(FILE_READ_DIR_MAX_PAGE_ENTRIES).optional()
  })
)

export const ServerDirectoryBrowse = lazyZodSchema(() =>
  z.object({
    path: z
      .unknown()
      .transform((v) => (typeof v === 'string' ? v : ''))
      .pipe(z.string()),
    // Older hosts strip it and answer without isGitRepo, which callers read as "unknown".
    markGitRepos: z.boolean().optional()
  })
)

export const FileChunkRange = {
  offset: lazyZodSchema(() => z.number().int().nonnegative()),
  length: lazyZodSchema(() =>
    z
      .number()
      .int()
      .positive()
      .max(512 * 1024)
  )
}

export const FileReadChunk = lazyZodSchema(() => FileOpen.extend(FileChunkRange))

export const DocPreviewFileReadChunk = lazyZodSchema(() =>
  DocPreviewFileRead.extend(FileChunkRange).extend({
    /** Streams audio/video past the whole-read caps; older hosts drop it and keep refusing media. */
    media: z.boolean().optional(),
    streamHtml: z.boolean().optional()
  })
)

export const FileSearch = lazyZodSchema(() =>
  WorktreeSelector.extend({
    query: requiredString('Missing search query'),
    caseSensitive: z.boolean().optional(),
    wholeWord: z.boolean().optional(),
    useRegex: z.boolean().optional(),
    includePattern: z.string().optional(),
    excludePattern: z.string().optional(),
    maxResults: z.number().int().positive().optional()
  })
)

// Optional maxResults aligns remote callers with desktop caps; older hosts strip it and retain their defaults.
export const FileListAll = lazyZodSchema(() =>
  WorktreeSelector.extend({
    candidatePaths: z
      .array(z.string().max(64 * 1024))
      .max(100)
      .optional(),
    includeIgnored: z.boolean().optional(),
    followSymlinks: z.boolean().optional(),
    excludePaths: z.array(z.string()).optional(),
    maxResults: z.number().int().positive().optional()
  })
)

export const FileUnwatch = lazyZodSchema(() =>
  z.object({
    subscriptionId: z
      .unknown()
      .transform((value) => (typeof value === 'string' && value.length > 0 ? value : ''))
      .pipe(z.string().min(1, 'Missing subscriptionId'))
  })
)
