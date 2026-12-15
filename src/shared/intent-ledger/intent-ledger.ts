export type IntentLedgerSource = 'hold-decision' | 'workflow-commit' | 'manual'
export type IntentLedgerEntryOrigin = 'repo' | 'local'

export type IntentLedgerEntry = {
  id: string
  createdAt: number
  source: IntentLedgerSource
  paths: string[]
  decision: string
  why: string
  runId?: string
  commitSha?: string
  issueKey?: string
  prKey?: string
  agent?: string
  model?: string
  sessionId?: string
}

export type IntentLedgerScopedEntry = IntentLedgerEntry & {
  origin: IntentLedgerEntryOrigin
}

export type IntentLedgerFile = {
  version: 1
  entries: IntentLedgerEntry[]
}

const DEFAULT_MAX_ENTRIES = 80
const DEFAULT_MAX_INJECTED_ITEMS = 5
const DEFAULT_MAX_INJECTED_CHARS = 1200

function normalizeRepoPath(raw: string): string {
  return raw.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
}

function isIntentLedgerSource(value: unknown): value is IntentLedgerSource {
  return value === 'hold-decision' || value === 'workflow-commit' || value === 'manual'
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseEntry(raw: unknown): IntentLedgerEntry | null {
  if (!isPlainObject(raw)) {
    return null
  }
  const record = raw
  if (
    typeof record.id !== 'string' ||
    !record.id.trim() ||
    typeof record.createdAt !== 'number' ||
    !Number.isFinite(record.createdAt) ||
    !isIntentLedgerSource(record.source) ||
    typeof record.decision !== 'string' ||
    !record.decision.trim() ||
    typeof record.why !== 'string' ||
    !record.why.trim()
  ) {
    return null
  }
  const paths = Array.isArray(record.paths)
    ? [
        ...new Set(
          record.paths
            .filter((item): item is string => typeof item === 'string')
            .map(normalizeRepoPath)
            .filter(Boolean)
        )
      ]
    : []
  return {
    id: record.id.trim(),
    createdAt: record.createdAt,
    source: record.source,
    paths,
    decision: record.decision.trim(),
    why: record.why.trim(),
    ...(typeof record.runId === 'string' && record.runId.trim()
      ? { runId: record.runId.trim() }
      : {}),
    ...(typeof record.commitSha === 'string' && record.commitSha.trim()
      ? { commitSha: record.commitSha.trim() }
      : {}),
    ...(typeof record.issueKey === 'string' && record.issueKey.trim()
      ? { issueKey: record.issueKey.trim() }
      : {}),
    ...(typeof record.prKey === 'string' && record.prKey.trim()
      ? { prKey: record.prKey.trim() }
      : {}),
    ...(typeof record.agent === 'string' && record.agent.trim()
      ? { agent: record.agent.trim() }
      : {}),
    ...(typeof record.model === 'string' && record.model.trim()
      ? { model: record.model.trim() }
      : {}),
    ...(typeof record.sessionId === 'string' && record.sessionId.trim()
      ? { sessionId: record.sessionId.trim() }
      : {})
  }
}

export function parseIntentLedgerJson(raw: string): IntentLedgerEntry[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  const list = Array.isArray(parsed)
    ? parsed
    : isPlainObject(parsed) && Array.isArray(parsed.entries)
      ? parsed.entries
      : []
  return list.map(parseEntry).filter((entry): entry is IntentLedgerEntry => entry !== null)
}

export function serializeIntentLedgerJson(entries: readonly IntentLedgerEntry[]): string {
  const file: IntentLedgerFile = { version: 1, entries: [...entries] }
  return `${JSON.stringify(file, null, 2)}\n`
}

function entryDedupeKey(entry: Pick<IntentLedgerEntry, 'source' | 'decision' | 'why'>): string {
  return `${entry.source}\0${entry.decision.trim().toLowerCase()}\0${entry.why.trim().toLowerCase()}`
}

export function appendIntentLedgerEntry(
  existing: readonly IntentLedgerEntry[],
  next: IntentLedgerEntry,
  maxEntries = DEFAULT_MAX_ENTRIES
): IntentLedgerEntry[] {
  const normalizedNext: IntentLedgerEntry = {
    ...next,
    paths: [...new Set(next.paths.map(normalizeRepoPath).filter(Boolean))],
    decision: next.decision.trim(),
    why: next.why.trim()
  }
  if (!normalizedNext.decision || !normalizedNext.why) {
    return [...existing]
  }
  const nextKey = entryDedupeKey(normalizedNext)
  const merged = existing.filter((item) => entryDedupeKey(item) !== nextKey)
  merged.push(normalizedNext)
  merged.sort((left, right) => right.createdAt - left.createdAt)
  return merged.slice(0, Math.max(1, maxEntries))
}

export function removeIntentLedgerEntry(
  existing: readonly IntentLedgerEntry[],
  id: string
): IntentLedgerEntry[] {
  const targetId = id.trim()
  return targetId ? existing.filter((entry) => entry.id !== targetId) : [...existing]
}

export function mergeScopedIntentLedgers(
  repoEntries: readonly IntentLedgerEntry[],
  localEntries: readonly IntentLedgerEntry[]
): IntentLedgerScopedEntry[] {
  const repoKeys = new Set(repoEntries.map(entryDedupeKey))
  return mergeIntentLedgers(repoEntries, localEntries).map((entry) => ({
    ...entry,
    origin: repoKeys.has(entryDedupeKey(entry)) ? 'repo' : 'local'
  }))
}

export function mergeIntentLedgers(
  ...sources: readonly (readonly IntentLedgerEntry[])[]
): IntentLedgerEntry[] {
  const byKey = new Map<string, IntentLedgerEntry>()
  for (const list of sources) {
    for (const entry of list) {
      const key = entryDedupeKey(entry)
      const prev = byKey.get(key)
      if (!prev || entry.createdAt >= prev.createdAt) {
        byKey.set(key, entry)
      }
    }
  }
  return [...byKey.values()].sort((left, right) => right.createdAt - left.createdAt)
}

/** Extract a commit intent entry only when the commit body explains why (skip body-less one-liners). */
export function extractCommitIntentEntry(input: {
  message: string
  paths?: readonly string[]
  runId?: string
  commitSha?: string
  issueKey?: string
  prKey?: string
  agent?: string
  model?: string
  sessionId?: string
}): Omit<IntentLedgerEntry, 'id' | 'createdAt'> | null {
  const lines = input.message.trim().split(/\r?\n/)
  const subject = lines[0]?.trim() ?? ''
  const bodyLines = lines
    .slice(1)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        !/^(?:Mio-Run|Mio-Task|Mio-Commit-Receipt|Co-Authored-By|Signed-off-by):/i.test(line)
    )
  const why = bodyLines.join(' ').trim()
  if (!subject || why.length < 12) {
    return null
  }
  return {
    source: 'workflow-commit',
    paths: [...new Set((input.paths ?? []).map(normalizeRepoPath).filter(Boolean))].slice(0, 12),
    decision: subject.slice(0, 200),
    why: why.slice(0, 500),
    ...(input.runId ? { runId: input.runId } : {}),
    ...(input.commitSha ? { commitSha: input.commitSha } : {}),
    ...(input.issueKey ? { issueKey: input.issueKey } : {}),
    ...(input.prKey ? { prKey: input.prKey } : {}),
    ...(input.agent ? { agent: input.agent } : {}),
    ...(input.model ? { model: input.model } : {}),
    ...(input.sessionId ? { sessionId: input.sessionId } : {})
  }
}

function tokenizeQuery(text: string): Set<string> {
  const tokens = new Set<string>()
  for (const match of text.toLowerCase().matchAll(/[a-z0-9][a-z0-9_-]{2,}|[\u4e00-\u9fff]{2,}/g)) {
    tokens.add(match[0])
  }
  return tokens
}

function pathPrefixMatchScore(entryPath: string, targetPath: string): number {
  if (entryPath === targetPath) {
    return 10
  }
  if (targetPath.startsWith(`${entryPath}/`) || entryPath.startsWith(`${targetPath}/`)) {
    return 6
  }
  const entryDir = entryPath.includes('/') ? entryPath.slice(0, entryPath.lastIndexOf('/')) : ''
  const targetDir = targetPath.includes('/') ? targetPath.slice(0, targetPath.lastIndexOf('/')) : ''
  if (entryDir && targetDir && (entryDir === targetDir || targetDir.startsWith(`${entryDir}/`))) {
    return 4
  }
  return 0
}

function formatEntryLine(entry: IntentLedgerEntry): string {
  const scope = entry.paths.length > 0 ? `[${entry.paths.slice(0, 3).join(', ')}] ` : ''
  const prefix = entry.source === 'hold-decision' ? 'Decision: ' : ''
  return `- ${scope}${prefix}${entry.decision} — Why: ${entry.why}`
}

export function selectRelevantIntentEntries(
  entries: readonly IntentLedgerEntry[],
  query: {
    objective?: string
    targetPaths?: readonly string[]
    maxItems?: number
    maxChars?: number
  } = {}
): IntentLedgerEntry[] {
  if (entries.length === 0) {
    return []
  }
  const maxItems = query.maxItems ?? DEFAULT_MAX_INJECTED_ITEMS
  const maxChars = query.maxChars ?? DEFAULT_MAX_INJECTED_CHARS
  const objectiveTokens = query.objective ? tokenizeQuery(query.objective) : new Set<string>()
  const targets = (query.targetPaths ?? []).map(normalizeRepoPath).filter(Boolean)

  const scored = entries.map((entry) => {
    let score = 0
    if (entry.paths.length === 0) {
      // Repo-wide constraints remain eligible when no narrower path match crowds them out.
      score += 2
    }
    for (const target of targets) {
      for (const entryPath of entry.paths) {
        score += pathPrefixMatchScore(entryPath, target)
      }
    }
    if (objectiveTokens.size > 0) {
      const haystack = `${entry.paths.join(' ')} ${entry.decision} ${entry.why}`.toLowerCase()
      for (const token of objectiveTokens) {
        if (haystack.includes(token)) {
          score += 2
        }
      }
    }
    return { entry, score }
  })

  scored.sort(
    (left, right) => right.score - left.score || right.entry.createdAt - left.entry.createdAt
  )

  const selected: IntentLedgerEntry[] = []
  let chars = 0
  for (const { entry, score } of scored) {
    if (selected.length >= maxItems) {
      break
    }
    if (score === 0 && (objectiveTokens.size > 0 || targets.length > 0)) {
      continue
    }
    const line = formatEntryLine(entry)
    if (selected.length > 0 && chars + line.length + 1 > maxChars) {
      break
    }
    selected.push(entry)
    chars += line.length + 1
  }
  return selected
}

export function formatIntentLedgerPromptSection(
  entries: readonly IntentLedgerEntry[]
): string | undefined {
  if (entries.length === 0) {
    return undefined
  }
  return [
    'Recorded project intent (honor these prior decisions; ask via --hold before reversing them):',
    ...entries.map(formatEntryLine)
  ].join('\n')
}
