import type { PipelineExecution } from './automation-pipeline'
import { didAutomationPrecheckPass } from './launch/automation-precheck'

export type FactoryRunSample = {
  runId: string
  stopped?: string
  checkPassedFirstTry: boolean | null
  repairRounds: number
  reviewVerdict?: 'pass' | 'needs_changes' | 'inconclusive'
  reviewCategories: string[]
  alignmentHolds: number
  failureReasons: string[]
}

export type FactoryHealthMetrics = {
  totalRuns: number
  completedRuns: number
  firstPassRate: number | null
  avgRepairRounds: number
  reviewPassRate: number | null
  alignmentHolds: number
  topFailurePatterns: { reason: string; count: number }[]
}

export type FactoryReflectProposalKind = 'intent-rule' | 'check-gate' | 'skill-trim'

export type FactoryReflectProposal = {
  id: string
  kind: FactoryReflectProposalKind
  title: string
  rationale: string
  suggestedDecision?: string
  suggestedWhy?: string
  paths?: string[]
}

export type FactorySkillDiagnostic = {
  name: string
  status: 'ok' | 'warn' | 'error'
  estimatedTokens: number
}

export type FactoryReflectReport = {
  verdict: 'no-change' | 'propose'
  noChangeReason?: string
  metrics: FactoryHealthMetrics
  intentCount: number
  skillWarnings: number
  proposals: FactoryReflectProposal[]
}

function normalizeFailureSignature(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\b[0-9a-f]{7,40}\b/gi, '<sha>')
    .slice(0, 120)
}

export function extractFactoryRunSample(
  runId: string,
  execution: PipelineExecution
): FactoryRunSample {
  const gateVisits = execution.visits.filter((visit) => visit.test)
  const checkVisits = gateVisits.filter((visit) => {
    const node = execution.graph.nodes.find((entry) => entry.id === visit.nodeId)
    const gate = node?.testGate
    if (!gate) {
      return false
    }
    return !('operation' in gate) || !gate.operation || gate.operation === 'verify-fix'
  })

  const firstCheck = checkVisits.find((visit) => visit.round === 1) ?? checkVisits[0]
  const checkPassedFirstTry = firstCheck?.test ? didAutomationPrecheckPass(firstCheck.test) : null
  const maxCheckRound = checkVisits.reduce((max, visit) => Math.max(max, visit.round), 0)
  const repairRounds = maxCheckRound > 1 ? maxCheckRound - 1 : 0

  const reviewVisit = execution.visits.findLast((visit) => visit.test?.reviewSummary)
  const reviewSummary = reviewVisit?.test?.reviewSummary
  const reviewCategories = reviewSummary
    ? [...new Set(reviewSummary.findings.map((finding) => finding.category.trim()).filter(Boolean))]
    : []

  const alignmentHolds = execution.visits.filter((visit) => visit.resolvedHold || visit.hold).length

  const failureReasons: string[] = []
  for (const visit of gateVisits) {
    if (visit.test && !didAutomationPrecheckPass(visit.test)) {
      const reason = visit.test.error?.trim() || visit.test.command?.trim()
      if (reason) {
        failureReasons.push(normalizeFailureSignature(reason))
      }
    }
  }
  if (execution.stopped?.trim()) {
    failureReasons.push(normalizeFailureSignature(execution.stopped))
  }

  return {
    runId,
    ...(execution.stopped ? { stopped: execution.stopped } : {}),
    checkPassedFirstTry,
    repairRounds,
    ...(reviewSummary ? { reviewVerdict: reviewSummary.verdict } : {}),
    reviewCategories,
    alignmentHolds,
    failureReasons
  }
}

export function computeFactoryHealthMetrics(
  samples: readonly FactoryRunSample[]
): FactoryHealthMetrics {
  const totalRuns = samples.length
  const completedRuns = samples.filter((sample) => !sample.stopped).length

  const checkSamples = samples.filter((sample) => sample.checkPassedFirstTry !== null)
  const firstPassCount = checkSamples.filter((sample) => sample.checkPassedFirstTry === true).length
  const firstPassRate =
    checkSamples.length > 0 ? Math.round((firstPassCount / checkSamples.length) * 100) : null

  const totalRepairRounds = samples.reduce((sum, sample) => sum + sample.repairRounds, 0)
  const avgRepairRounds = totalRuns > 0 ? Math.round((totalRepairRounds / totalRuns) * 10) / 10 : 0

  const reviewSamples = samples.filter((sample) => sample.reviewVerdict !== undefined)
  const reviewPassCount = reviewSamples.filter((sample) => sample.reviewVerdict === 'pass').length
  const reviewPassRate =
    reviewSamples.length > 0 ? Math.round((reviewPassCount / reviewSamples.length) * 100) : null

  const alignmentHolds = samples.reduce((sum, sample) => sum + sample.alignmentHolds, 0)

  const failureCounts = new Map<string, number>()
  for (const sample of samples) {
    for (const reason of new Set(sample.failureReasons)) {
      failureCounts.set(reason, (failureCounts.get(reason) ?? 0) + 1)
    }
  }
  const topFailurePatterns = [...failureCounts.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((left, right) => right.count - left.count || left.reason.localeCompare(right.reason))
    .slice(0, 5)

  return {
    totalRuns,
    completedRuns,
    firstPassRate,
    avgRepairRounds,
    reviewPassRate,
    alignmentHolds,
    topFailurePatterns
  }
}

/** Synthesize high-signal factory improvements with an explicit NO_CHANGE guardrail when healthy. */
export function synthesizeFactoryReflectReport(input: {
  samples: readonly FactoryRunSample[]
  intentCount: number
  skillDiagnostics?: readonly FactorySkillDiagnostic[]
}): FactoryReflectReport {
  const metrics = computeFactoryHealthMetrics(input.samples)
  const skills = input.skillDiagnostics ?? []
  const skillWarnings = skills.filter((skill) => skill.status !== 'ok').length
  const proposals: FactoryReflectProposal[] = []

  const repeatedFailure = metrics.topFailurePatterns.find((pattern) => pattern.count >= 2)
  if (repeatedFailure) {
    proposals.push({
      id: `repeat-failure:${repeatedFailure.reason}`,
      kind: 'check-gate',
      title: `Prevent recurring check failure (${repeatedFailure.count}x)`,
      rationale: `Observed "${repeatedFailure.reason}" across ${repeatedFailure.count} recent runs.`,
      suggestedDecision: `Avoid triggering: ${repeatedFailure.reason}`,
      suggestedWhy: `Repeatedly broke ${repeatedFailure.count} recent workflow runs; codify as an upfront project constraint.`
    })
  }

  const categoryCounts = new Map<string, number>()
  for (const sample of input.samples) {
    for (const category of sample.reviewCategories) {
      categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + 1)
    }
  }
  const topReviewCategory = [...categoryCounts.entries()]
    .filter(([, count]) => count >= 2)
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))[0]
  if (topReviewCategory) {
    const [category, count] = topReviewCategory
    proposals.push({
      id: `review-category:${category}`,
      kind: 'intent-rule',
      title: `Codify recurring review feedback: ${category} (${count}x)`,
      rationale: `Code review flagged "${category}" in ${count} recent runs.`,
      suggestedDecision: `Enforce ${category} standards before requesting review`,
      suggestedWhy: `Recurring review finding category (${count} runs); adding an explicit intent rule reduces rework.`
    })
  }

  const errorSkills = skills.filter((skill) => skill.status === 'error')
  if (errorSkills.length > 0) {
    const names = errorSkills
      .slice(0, 3)
      .map((skill) => skill.name)
      .join(', ')
    proposals.push({
      id: `skill-trim:${names}`,
      kind: 'skill-trim',
      title: `Trim or split oversized/broken skills (${errorSkills.length})`,
      rationale: `Skill validator flagged errors in: ${names}. Oversized skills degrade long-running agent accuracy.`
    })
  }

  if (proposals.length === 0) {
    const noChangeReason =
      metrics.totalRuns === 0
        ? 'No workflow runs recorded for this workspace yet. Run a workflow to collect baseline metrics.'
        : 'Recent workflow runs are healthy with no recurring failure patterns. No factory changes needed.'
    return {
      verdict: 'no-change',
      noChangeReason,
      metrics,
      intentCount: input.intentCount,
      skillWarnings,
      proposals: []
    }
  }

  return {
    verdict: 'propose',
    metrics,
    intentCount: input.intentCount,
    skillWarnings,
    proposals: proposals.slice(0, 3)
  }
}
