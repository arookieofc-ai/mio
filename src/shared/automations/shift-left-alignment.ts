import { classifyChangedPathsRisk } from './change-risk-classification'

export type ShiftLeftRiskLevel = 'L0' | 'L1' | 'L2'

export const ALIGNMENT_REQUIRED_MARKER = 'ALIGNMENT_REQUIRED: L2'

export const ANALYZE_SHIFT_LEFT_PROMPT_GUIDANCE = [
  'Inspect the workspace and report an implementation plan. Leave files and Git history untouched.',
  'List the exact planned file paths to create or modify.',
  `If the plan touches L2 high-stakes areas (auth/security/permissions, billing/payments, migrations, CI/release/lockfile config, or cross-module public contracts), include a concise alignment summary (Scope & non-goals, Key types/contracts, Acceptance criteria) and end with ${ALIGNMENT_REQUIRED_MARKER}.`,
  'For routine L0/L1 work, omit that marker so implementation proceeds without holding.'
].join(' ')

export const COORDINATOR_SHIFT_LEFT_ALIGNMENT_RULE =
  'Shift-left alignment: after an analysis visit completes, if its report includes ALIGNMENT_REQUIRED: L2 or proposes changes to L2 high-stakes paths (auth, security, billing, migrations, CI/release config, or shared contracts), route --hold "<concise alignment summary: scope, key contracts, acceptance criteria + confirm question>" BEFORE routing to implementation. For routine L0/L1 changes, do not hold; route directly to implementation.'

const EXPLICIT_L2_MARKER_RE = /(?:^|\n)\s*ALIGNMENT_REQUIRED\s*:\s*L2\b/i
const BACKTICK_TOKEN_RE = /`([^`\r\n]{2,240})`/g
const BARE_PATH_RE =
  /(?:^|[\s([{"'])((?:\.?[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+|(?:pnpm-lock\.yaml|package-lock\.json|npm-shrinkwrap\.json|\.gitlab-ci\.yml|pipeline\.yaml|Jenkinsfile))(?=$|[\s)\]}"',:;])/g

const NON_PATH_PREFIXES = ['http://', 'https://', 'file://', 'mailto:', '--', '//']

function normalizeCandidatePath(raw: string): string | null {
  const trimmed = raw
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .replace(/[),.:;]+$/, '')
  if (!trimmed || trimmed.includes(' ') || trimmed.includes('\t')) {
    return null
  }
  const lower = trimmed.toLowerCase()
  if (NON_PATH_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return null
  }
  const normalized = trimmed.replace(/\\/g, '/').replace(/^\.\//, '')
  if (!normalized || normalized.startsWith('/')) {
    return null
  }
  if (
    normalized.includes('/') ||
    /^(?:pnpm-lock\.yaml|package-lock\.json|npm-shrinkwrap\.json|\.gitlab-ci\.yml|pipeline\.yaml|jenkinsfile)$/i.test(
      normalized
    )
  ) {
    return normalized
  }
  return null
}

export function extractPlannedPathsFromAnalysis(report: string): string[] {
  const seen = new Set<string>()
  for (const match of report.matchAll(BACKTICK_TOKEN_RE)) {
    const candidate = normalizeCandidatePath(match[1] ?? '')
    if (candidate) {
      seen.add(candidate)
    }
  }
  for (const match of report.matchAll(BARE_PATH_RE)) {
    const candidate = normalizeCandidatePath(match[1] ?? '')
    if (candidate) {
      seen.add(candidate)
    }
  }
  return [...seen]
}

export type ShiftLeftAlignmentAssessment = {
  requiresAlignment: boolean
  riskLevel: ShiftLeftRiskLevel
  explicitMarker: boolean
  protectedPaths: string[]
  plannedPaths: string[]
}

export function assessAnalysisShiftLeftAlignment(
  report: string,
  isCustomProtected?: (normalizedPath: string) => boolean
): ShiftLeftAlignmentAssessment {
  const explicitMarker = EXPLICIT_L2_MARKER_RE.test(report)
  const plannedPaths = extractPlannedPathsFromAnalysis(report)
  const risk = classifyChangedPathsRisk(plannedPaths, isCustomProtected)
  const protectedPaths = risk.level === 'L2' ? risk.findings.map((finding) => finding.path) : []
  const requiresAlignment = explicitMarker || risk.level === 'L2'
  const riskLevel: ShiftLeftRiskLevel = requiresAlignment ? 'L2' : risk.level === 'L0' ? 'L0' : 'L1'
  return {
    requiresAlignment,
    riskLevel,
    explicitMarker,
    protectedPaths,
    plannedPaths
  }
}

export function formatShiftLeftHoldRequirementError(
  assessment: ShiftLeftAlignmentAssessment
): string {
  if (assessment.protectedPaths.length > 0) {
    const listed = assessment.protectedPaths.slice(0, 5).join(', ')
    return `Shift-left alignment required before implementation: analysis targets L2 high-stakes paths (${listed}). Route --hold with a concise scope, contract, and acceptance summary first.`
  }
  return 'Shift-left alignment required before implementation: analysis flagged ALIGNMENT_REQUIRED: L2. Route --hold with a concise scope, contract, and acceptance summary first.'
}
