import type { ImpactReport } from '../../../../shared/architecture/impact-report'
import type { ArchitectureSource } from '../../../../shared/architecture/project-graph'
import type { Translate } from '@/i18n/use-translate'

export type ReviewItem = {
  label: string
  note?: string
  moduleId?: string
  sources?: ArchitectureSource[]
  file?: string
  historical?: boolean
  code?: boolean
}

export type ReviewSection = {
  title: string
  items: ReviewItem[]
  hint?: string
}

export function snapshotContext(report: ImpactReport, t: Translate): ReviewItem[] {
  const diff = report.comparison
  if (!diff) {
    return []
  }
  const added = t('architecture.onlyTarget', 'Target only')
  const removed = t('architecture.onlyBase', 'Baseline only')
  return [
    ...diff.addedModules.map((label) => ({ label, note: added })),
    ...diff.removedModules.map((label) => ({ label, note: removed })),
    ...diff.changedModules.map(({ before, after }) => ({
      label: before === after ? after : `${before} → ${after}`,
      note: t('architecture.moduleRevision', 'Module name, ownership or entry file changed')
    })),
    ...diff.addedDependencies.map((edge) => ({
      label: `${edge.caller} → ${edge.dependency}`,
      note: added,
      sources: [edge.source]
    })),
    ...diff.removedDependencies.map((edge) => ({
      label: `${edge.caller} → ${edge.dependency}`,
      note: removed,
      historical: true,
      sources: [edge.source]
    })),
    ...diff.baselineOnly.map((mod) => ({
      label: mod.label,
      note: mod.direct
        ? t('architecture.previousOwner', 'Previous owner outside the current impact set')
        : t('architecture.previousCaller', 'Caller only in baseline impact'),
      historical: true,
      sources: [mod.source]
    })),
    ...diff.addedReferences.map((ref) => ({
      label: ref.target,
      code: true,
      sources: [ref.source],
      note: t('architecture.newRef', 'Reference seen only in the latest snapshot')
    })),
    ...diff.baselineReferences.map((ref) => ({
      label: ref.target,
      code: true,
      historical: true,
      sources: [ref.source],
      note: diff.referencesComparable
        ? t('architecture.lostRef', 'Reference seen only in baseline')
        : t('architecture.historicalRef', 'Baseline reference, latest coverage unknown')
    }))
  ]
}

export function recommendedChecks(report: ImpactReport, t: Translate): ReviewItem[] {
  const labels = new Map(report.modules.map((mod) => [mod.id, mod.label]))
  return report.suggestedChecks.map((check) => {
    switch (check.kind) {
      case 'overlap':
        return {
          label: t(
            'architecture.checkOverlap',
            'Review the combined diff of files edited by multiple sessions.'
          )
        }
      case 'unmapped':
        return {
          label: t(
            'architecture.checkUnmapped',
            'Check ownership and search for callers of unmapped paths.'
          )
        }
      case 'previous-callers':
        return {
          label: t(
            'architecture.checkPrevious',
            'Check whether previous callers still need a migration or a replacement.'
          )
        }
      case 'module':
      case 'route':
      case 'entry': {
        const label =
          check.kind === 'module'
            ? check.text
            : check.kind === 'route'
              ? t('architecture.checkFlow', 'Exercise the path {{route}}.', {
                  route: check.labels.join(' → ')
                })
              : t('architecture.checkEntry', 'Check the behavior exposed by {{entry}}.', {
                  entry: check.path
                })
        return { label, note: labels.get(check.moduleId), moduleId: check.moduleId }
      }
    }
  })
}

export function reportWarnings(report: ImpactReport, t: Translate) {
  const warnings: string[] = []
  if (report.scope.kind !== 'session') {
    warnings.push(
      t(
        'architecture.gitAttribution',
        'This Git scope may include changes by multiple people or agents.'
      )
    )
  }
  if (report.timing?.snapshotPredatesTurn) {
    warnings.push(
      t(
        'architecture.earlySnapshot',
        'The latest snapshot predates a selected turn. Scan again after editing.'
      )
    )
  }
  if (report.timing?.baselineAfterTurnStart) {
    warnings.push(
      t(
        'architecture.lateBaseline',
        'The baseline was captured after the first selected turn started. It may already include some of these changes.'
      )
    )
  }
  if (report.stale) {
    warnings.push(
      t('architecture.stale', 'HEAD changed since this map was generated. Refresh the map.')
    )
  }
  if (report.truncated) {
    warnings.push(
      t(
        'architecture.truncated',
        'Coverage is partial. Some files or relationships may be missing.'
      )
    )
  }
  if (report.comparison?.providerChanged) {
    warnings.push(
      t(
        'architecture.providerChanged',
        'The snapshots have different sources. Module grouping and coverage may differ.'
      )
    )
  }
  if (report.summary.overlaps) {
    warnings.push(
      t(
        'architecture.multiSession',
        'Other sessions also edited {{count}} of these files. Review their combined effect.',
        { count: report.summary.overlaps }
      )
    )
  }
  return warnings
}
