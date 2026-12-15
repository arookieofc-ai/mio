export type IrreversibleActionKind =
  | 'git-force-push'
  | 'git-history-discard'
  | 'destructive-migration'
  | 'release-or-publish'
  | 'pr-auto-merge'

export type IrreversibleActionAssessment =
  | { irreversible: false }
  | {
      irreversible: true
      level: 'L3'
      kind: IrreversibleActionKind
      matched: string
      reason: string
    }

type CommandGuardRule = {
  kind: IrreversibleActionKind
  pattern: RegExp
  reason: string
}

const COMMAND_GUARD_RULES: readonly CommandGuardRule[] = [
  {
    kind: 'git-force-push',
    pattern: /\bgit\s+push\b[^\n]*?(?:^|\s)(?:--force(?:-with-lease)?|-f)(?=\s|$)/i,
    reason:
      'L3 irreversible action: force-pushing rewrites remote Git history and requires explicit human confirmation.'
  },
  {
    kind: 'git-history-discard',
    pattern: /\bgit\s+(?:reset\s+--hard|clean\s+-[a-z]*f[a-z]*d|clean\s+-[a-z]*d[a-z]*f)\b/i,
    reason:
      'L3 irreversible action: discarding uncommitted work with git reset --hard or git clean -fd requires explicit human confirmation.'
  },
  {
    kind: 'destructive-migration',
    pattern:
      /\b(?:prisma\s+migrate\s+reset|drizzle-kit\s+drop|drop\s+(?:table|database|schema)|truncate\s+table)\b/i,
    reason:
      'L3 irreversible action: destructive database migration or data truncation requires explicit human confirmation.'
  },
  {
    kind: 'release-or-publish',
    pattern: /\b(?:(?:npm|pnpm|yarn|cargo)\s+publish|gh\s+release\s+create)\b/i,
    reason:
      'L3 irreversible action: publishing packages or creating a release cannot run unattended and requires explicit human confirmation.'
  },
  {
    kind: 'pr-auto-merge',
    pattern: /\b(?:gh\s+pr\s+merge|glab\s+mr\s+merge)\b/i,
    reason:
      'L3 irreversible action: merging a pull/merge request requires explicit human confirmation.'
  }
]

const DESTRUCTIVE_SQL_ADDED_LINE_RE =
  /\b(?:drop\s+(?:table|database|schema)\s+(?:if\s+exists\s+)?[a-z0-9_."`-]+|alter\s+table\s+[a-z0-9_."`-]+\s+drop\s+(?:column\s+)?[a-z0-9_."`-]+|truncate\s+table\s+[a-z0-9_."`-]+)/i

export function classifyIrreversibleCommand(command: string): IrreversibleActionAssessment {
  const normalized = command.trim()
  if (!normalized) {
    return { irreversible: false }
  }
  for (const rule of COMMAND_GUARD_RULES) {
    const match = rule.pattern.exec(normalized)
    if (match) {
      return {
        irreversible: true,
        level: 'L3',
        kind: rule.kind,
        matched: match[0].trim(),
        reason: rule.reason
      }
    }
  }
  return { irreversible: false }
}

/** Detect added destructive SQL/schema statements inside a unified diff or numbered patch. */
export function classifyIrreversibleDiff(diffText: string): IrreversibleActionAssessment {
  for (const rawLine of diffText.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.replace(/^L\d+:\s*/, '')
    if (!line.startsWith('+') || line.startsWith('+++')) {
      continue
    }
    const content = line.slice(1)
    const match = DESTRUCTIVE_SQL_ADDED_LINE_RE.exec(content)
    if (match) {
      return {
        irreversible: true,
        level: 'L3',
        kind: 'destructive-migration',
        matched: match[0].trim(),
        reason:
          'L3 irreversible change: destructive SQL statement drops persisted data/schema and requires explicit human sign-off and rollback plan.'
      }
    }
  }
  return { irreversible: false }
}
