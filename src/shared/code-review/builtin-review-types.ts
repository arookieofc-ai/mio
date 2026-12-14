import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export type CodeReviewSeverity = 'critical' | 'high' | 'medium' | 'low'

export type CodeReviewFinding = {
  path: string
  line: number
  severity: CodeReviewSeverity
  category: string
  message: string
  suggestion?: string
}

export type CodeReviewExcludeReason =
  | 'lockfile'
  | 'generated'
  | 'binary'
  | 'secret'
  | 'deleted'
  | 'empty-diff'

export type CodeReviewExcludedFile = {
  path: string
  reason: CodeReviewExcludeReason
}

export type CodeReviewEngineKind = 'mio-magpie' | 'mio-agent' | 'external-ocr'

export type CodeReviewSummary = {
  engine: CodeReviewEngineKind
  model?: string
  heterogeneous?: boolean
  riskLevel?: 'L0' | 'L1' | 'L2' | 'unclassified'
  reviewedFiles: number
  excludedFiles: number
  findings: CodeReviewFinding[]
  verdict: 'pass' | 'needs_changes' | 'inconclusive'
}

const rawBatchResponseSchema = lazyZodSchema(() =>
  z.object({
    reviewedFiles: z.array(z.string().min(1)),
    findings: z.array(
      z.object({
        path: z.string().min(1),
        line: z.coerce.number().int().min(1),
        severity: z.enum(['critical', 'high', 'medium', 'low']),
        category: z.string().trim().min(1).max(60).default('correctness'),
        message: z.string().trim().min(1).max(1000),
        suggestion: z.string().trim().max(600).optional()
      })
    )
  })
)

function normalizePath(filePath: string): string {
  return filePath.trim().replace(/\\/g, '/').replace(/^\.\//, '')
}

function extractJsonObjectText(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) {
    return null
  }
  const fenced = /```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```/i.exec(trimmed)
  const candidate = fenced?.[1]?.trim() ?? trimmed
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start === -1 || end <= start) {
    return null
  }
  return candidate.slice(start, end + 1)
}

function findNearestChangedLine(
  line: number,
  changedLines: ReadonlySet<number>,
  tolerance = 5
): number | null {
  if (changedLines.size === 0) {
    return line
  }
  if (changedLines.has(line)) {
    return line
  }
  let best: number | null = null
  let bestDist = tolerance + 1
  for (const candidate of changedLines) {
    const dist = Math.abs(candidate - line)
    if (dist < bestDist) {
      bestDist = dist
      best = candidate
    }
  }
  return best
}

export type ParsedBatchReview =
  | { ok: true; findings: CodeReviewFinding[] }
  | { ok: false; error: string }

/** Validate batch JSON, enforce 100% file coverage, and reject findings outside changed hunks. */
export function parseBatchReviewOutput(
  rawText: string,
  expectedChangedLinesByFile: ReadonlyMap<string, ReadonlySet<number>>
): ParsedBatchReview {
  const jsonText = extractJsonObjectText(rawText)
  if (!jsonText) {
    return { ok: false, error: 'Reviewer did not return a JSON object.' }
  }
  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(jsonText)
  } catch {
    return { ok: false, error: 'Reviewer returned malformed JSON.' }
  }
  const validated = rawBatchResponseSchema.safeParse(parsedJson)
  if (!validated.success) {
    return { ok: false, error: 'Reviewer JSON did not match the required review schema.' }
  }

  const reviewedSet = new Set(validated.data.reviewedFiles.map(normalizePath))
  const missingFiles = [...expectedChangedLinesByFile.keys()].filter(
    (filePath) => !reviewedSet.has(filePath)
  )
  if (missingFiles.length > 0) {
    return {
      ok: false,
      error: `Reviewer skipped ${missingFiles.length} file(s): ${missingFiles.slice(0, 3).join(', ')}`
    }
  }

  const seen = new Set<string>()
  const findings: CodeReviewFinding[] = []
  for (const item of validated.data.findings) {
    const filePath = normalizePath(item.path)
    const allowedLines = expectedChangedLinesByFile.get(filePath)
    if (!allowedLines) {
      continue
    }
    const anchoredLine = findNearestChangedLine(item.line, allowedLines)
    if (anchoredLine === null) {
      continue
    }
    const dedupeKey = `${filePath}:${anchoredLine}:${item.severity}:${item.message.toLowerCase()}`
    if (seen.has(dedupeKey)) {
      continue
    }
    seen.add(dedupeKey)
    findings.push({
      path: filePath,
      line: anchoredLine,
      severity: item.severity,
      category: item.category,
      message: item.message,
      ...(item.suggestion ? { suggestion: item.suggestion } : {})
    })
  }
  return { ok: true, findings }
}

export function evaluateCodeReviewVerdict(
  findings: readonly CodeReviewFinding[]
): 'pass' | 'needs_changes' {
  return findings.some((finding) => finding.severity !== 'low') ? 'needs_changes' : 'pass'
}

export function formatBuiltinReviewReport(
  summary: CodeReviewSummary,
  excluded: readonly CodeReviewExcludedFile[] = []
): string {
  const modelLabel = summary.model ? ` (${summary.model})` : ''
  const heteroLabel = summary.heterogeneous ? ' [heterogeneous]' : ''
  const header = `Mio Review [${summary.engine}]${modelLabel}${heteroLabel}: reviewed ${summary.reviewedFiles} file(s), ${summary.excludedFiles} excluded, ${summary.findings.length} finding(s).`
  const lines = [
    header,
    ...excluded.slice(0, 12).map((item) => `Excluded: ${item.path} (${item.reason})`),
    ...summary.findings.map(
      (finding) =>
        `${finding.path}:${finding.line} [${finding.severity}/${finding.category}] ${finding.message}${
          finding.suggestion ? ` — Suggestion: ${finding.suggestion}` : ''
        }`
    )
  ]
  return lines.join('\n')
}
