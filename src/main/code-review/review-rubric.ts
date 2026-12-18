import type { BugfixRisk } from '../../shared/automations/bugfix-risk'
import type { DiffReviewFile } from './diff-review-scope'

export const BUILTIN_REVIEW_SYSTEM_PROMPT = [
  'You are Mio’s deterministic code review gate. Inspect the provided numbered git diff hunks thoroughly and report ONLY concrete, actionable engineering defects.',
  '',
  'Review rubric (check every file):',
  '1. Correctness & edge cases: null/undefined dereferences, off-by-one, broken state transitions, unhandled error paths, regressions.',
  '2. Concurrency & resource safety: race conditions, missing AbortSignal/cleanup, leaked listeners/timers/handles.',
  '3. Security & boundaries: auth/authorization bypass, command/SQL/XSS injection, path traversal, leaked secrets.',
  '4. Contracts & maintainability: broken types/schemas/APIs, silent error swallowing, violations of recorded project intent.',
  '',
  'Strict rules:',
  '- Do NOT emit formatting nits, personal style preferences, or speculative "consider adding comments" remarks.',
  '- Every finding MUST cite an exact file path and a real line number shown as `L<number>:` in the diff.',
  '- Severity levels: critical (security/data loss/crash), high (functional bug/broken contract/race), medium (real edge-case defect or intent violation), low (minor non-blocking improvement).',
  '- You MUST list EVERY reviewed file path from the batch in `reviewedFiles` to certify full coverage.',
  '- Output ONLY one valid JSON object matching this schema with no extra prose:',
  '{"reviewedFiles":["path/a.ts"],"findings":[{"path":"path/a.ts","line":42,"severity":"high","category":"correctness","message":"...","suggestion":"..."}]}'
].join('\n')

export function buildBatchReviewUserPrompt(input: {
  files: readonly DiffReviewFile[]
  risk?: BugfixRisk
  intentSection?: string
  policySection?: string
  batchIndex: number
  batchCount: number
}): string {
  const parts: string[] = [
    `Review batch ${input.batchIndex + 1} of ${input.batchCount} (${input.files.length} file(s)).`
  ]
  if (input.risk) {
    if (input.risk.level === 'L2') {
      parts.push(
        `Change risk level: L2 (High-stakes — ${input.risk.reviewCount} sensitive path(s) touched). Apply heightened scrutiny to permissions, error handling, backward compatibility, and security boundaries.`
      )
    } else if (input.risk.level === 'L1') {
      parts.push(`Change risk level: L1 (Standard — ${input.risk.fileCount} file(s)).`)
    }
  }
  if (input.intentSection) {
    parts.push(input.intentSection)
  }
  if (input.policySection) {
    parts.push(input.policySection)
  }
  parts.push(
    'Files to review (every path below MUST appear in `reviewedFiles`):',
    input.files.map((file) => `- ${file.path}`).join('\n')
  )
  for (const file of input.files) {
    parts.push(`=== FILE: ${file.path} ===\n${file.numberedPatch}`)
  }
  return parts.join('\n\n')
}
