import { classifyChangedPathsRisk } from '../../shared/automations/change-risk-classification'
import { classifyIrreversibleDiff } from '../../shared/harness/irreversible-action-guard'
import {
  capReviewNits,
  evaluateCodeReviewVerdict,
  formatBuiltinReviewReport,
  parseBatchReviewOutput,
  type CodeReviewFinding,
  type CodeReviewSummary
} from '../../shared/code-review/builtin-review-types'
import {
  formatIntentLedgerPromptSection,
  selectRelevantIntentEntries
} from '../../shared/intent-ledger/intent-ledger'
import { errorMessage } from '../../shared/errors/error-message'
import { readWorkspaceIntentLedger } from '../intent-ledger/intent-ledger-store'
import { chunkReviewFiles, collectGitReviewScope } from './diff-review-scope'
import { createAgentReviewBackend, type ReviewBackend } from './agent-review-client'
import { formatReviewPolicyPromptSection, loadReviewPolicy } from './review-policy'
import { BUILTIN_REVIEW_SYSTEM_PROMPT, buildBatchReviewUserPrompt } from './review-rubric'

export type BuiltinCodeReviewRequest = {
  workdir: string
  base?: string
  authorAgent?: string
  authorModel?: string
  timeoutMs?: number
  signal?: AbortSignal
  backendOverride?: ReviewBackend | null
}

export type BuiltinCodeReviewResult = {
  verdict: 'pass' | 'needs_changes' | 'inconclusive'
  report: string
  summary: CodeReviewSummary
  args: readonly string[]
}

export async function runBuiltinCodeReview(
  request: BuiltinCodeReviewRequest
): Promise<BuiltinCodeReviewResult> {
  const args = request.base ? ['builtin-review', '--from', request.base] : ['builtin-review']
  try {
    const scope = await collectGitReviewScope({
      workdir: request.workdir,
      base: request.base,
      signal: request.signal
    })
    const risk = classifyChangedPathsRisk(scope.allChangedPaths)

    // No reviewable files (all excluded or docs-only L0 with nothing risky): fast-pass deterministically.
    if (scope.selected.length === 0) {
      const summary: CodeReviewSummary = {
        engine: 'mio-agent',
        riskLevel: risk.level,
        reviewedFiles: 0,
        excludedFiles: scope.excluded.length,
        findings: [],
        verdict: 'pass'
      }
      return {
        verdict: 'pass',
        report:
          scope.allChangedPaths.length === 0
            ? 'Mio Review: no pending changes to review.'
            : formatBuiltinReviewReport(summary, scope.excluded),
        summary,
        args
      }
    }

    if (risk.level === 'L0') {
      const summary: CodeReviewSummary = {
        engine: 'mio-agent',
        riskLevel: 'L0',
        reviewedFiles: scope.selected.length,
        excludedFiles: scope.excluded.length,
        findings: [],
        verdict: 'pass'
      }
      return {
        verdict: 'pass',
        report: `Mio Review [L0 fast-pass]: ${scope.selected.length} documentation file(s) changed; no code risk detected.`,
        summary,
        args
      }
    }

    const backend =
      request.backendOverride !== undefined
        ? request.backendOverride
        : createAgentReviewBackend(request)

    if (!backend) {
      const summary: CodeReviewSummary = {
        engine: 'mio-agent',
        riskLevel: risk.level,
        reviewedFiles: 0,
        excludedFiles: scope.excluded.length,
        findings: [],
        verdict: 'inconclusive'
      }
      return {
        verdict: 'inconclusive',
        report: 'Mio Review could not launch a local CLI agent to perform code review.',
        summary,
        args
      }
    }

    const intentEntries = await readWorkspaceIntentLedger(request.workdir).catch(() => [])
    const intentSection = formatIntentLedgerPromptSection(
      selectRelevantIntentEntries(intentEntries, {
        targetPaths: scope.selected.map((file) => file.path)
      })
    )
    const policySection = formatReviewPolicyPromptSection(
      await loadReviewPolicy(request.workdir, request.base)
    )
    const batches = chunkReviewFiles(scope.selected)
    const allFindings: CodeReviewFinding[] = []

    for (const file of scope.selected) {
      const irreversible = classifyIrreversibleDiff(file.numberedPatch)
      if (irreversible.irreversible) {
        const firstLine = [...file.changedLines][0] ?? 1
        allFindings.push({
          path: file.path,
          line: firstLine,
          severity: 'critical',
          category: 'irreversible-l3',
          message: `${irreversible.reason} (${irreversible.matched})`,
          suggestion:
            'Confirm explicit human sign-off and document a rollback/backfill plan before applying this migration.'
        })
      }
    }

    const reviewers = new Set<string>()
    let heterogeneous = true
    for (let index = 0; index < batches.length; index++) {
      request.signal?.throwIfAborted()
      const batch = batches[index]
      const userPrompt = buildBatchReviewUserPrompt({
        files: batch,
        risk,
        intentSection,
        policySection,
        batchIndex: index,
        batchCount: batches.length
      })
      const rawOutput = await backend.call(BUILTIN_REVIEW_SYSTEM_PROMPT, userPrompt, request.signal)
      reviewers.add(backend.agentId)
      heterogeneous &&= backend.heterogeneous
      const expected = new Map<string, ReadonlySet<number>>(
        batch.map((file) => [file.path, file.changedLines])
      )
      const parsed = parseBatchReviewOutput(rawOutput, expected)
      if (!parsed.ok) {
        const summary: CodeReviewSummary = {
          engine: backend.kind,
          model: [...reviewers].join(', '),
          heterogeneous,
          riskLevel: risk.level,
          reviewedFiles: 0,
          excludedFiles: scope.excluded.length,
          findings: [],
          verdict: 'inconclusive'
        }
        return {
          verdict: 'inconclusive',
          report: `Mio Review batch ${index + 1}/${batches.length} inconclusive: ${parsed.error}`,
          summary,
          args
        }
      }
      allFindings.push(...parsed.findings)
    }

    const capped = capReviewNits(allFindings)
    const verdict = evaluateCodeReviewVerdict(capped.findings)
    const summary: CodeReviewSummary = {
      engine: backend.kind,
      model: [...reviewers].join(', '),
      heterogeneous,
      riskLevel: risk.level,
      reviewedFiles: scope.selected.length,
      excludedFiles: scope.excluded.length,
      findings: capped.findings,
      omittedNits: capped.omittedNits,
      verdict
    }
    return {
      verdict,
      report: formatBuiltinReviewReport(summary, scope.excluded),
      summary,
      args
    }
  } catch (error) {
    request.signal?.throwIfAborted()
    const summary: CodeReviewSummary = {
      engine: 'mio-agent',
      reviewedFiles: 0,
      excludedFiles: 0,
      findings: [],
      verdict: 'inconclusive'
    }
    return {
      verdict: 'inconclusive',
      report: `Mio Review failed: ${errorMessage(error)}`,
      summary,
      args
    }
  }
}
