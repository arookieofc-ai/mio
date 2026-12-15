import type { ImpactReport } from '../../../../shared/architecture/impact-report'
import type { Translate } from '@/i18n/use-translate'
import { snapshotLabel } from './snapshot-label'
import {
  snapshotContext,
  reportWarnings,
  recommendedChecks,
  type ReviewItem,
  type ReviewSection
} from './impact-review'

export function impactDocument(report: ImpactReport, t: Translate, locale: string) {
  const { scope, files, modules, summary, snapshot, comparison } = report
  const agent = scope.kind === 'session'
  const title = agent
    ? t('architecture.agentReport', 'Agent change impact')
    : t('architecture.gitReport', 'Git change impact')
  const subtitle = agent
    ? [
        t('architecture.chat', 'Agent · {{name}}', { name: String(scope.sessionNumber ?? 1) }),
        scope.turnNumber !== undefined
          ? t('architecture.turn', 'Turn {{number}}', { number: scope.turnNumber })
          : t('architecture.session', 'Entire session')
      ].join(' · ')
    : scope.kind === 'commit'
      ? t('architecture.commit', 'Latest commit')
      : t('architecture.working', 'Working tree')
  const description = agent
    ? t(
        'architecture.agentOrigin',
        'Based on the selected chat edit records. Line totals count edits across turns and can include later reversals.'
      )
    : t(
        'architecture.gitOrigin',
        'The selected Git changes are evaluated against the latest available project map.'
      )
  const groups = [
    {
      title: t('architecture.directModules', 'Directly changed modules · {{count}}', {
        count: summary.direct
      }),
      items: modules.filter((mod) => mod.direct)
    },
    {
      title: t('architecture.possibleModules', 'Potentially affected modules · {{count}}', {
        count: summary.indirect
      }),
      items: modules.filter((mod) => !mod.direct)
    }
  ]
  const facts = [
    t('architecture.reportFiles', '{{count}} files', { count: summary.files }),
    t('architecture.reportReferences', 'References to changed files · {{count}}', {
      count: report.references.length
    }),
    t('architecture.unmappedCount', 'Unmapped files · {{count}}', { count: summary.unmapped })
  ]
  const allLines =
    files.length && files.every((file) => file.added !== undefined && file.removed !== undefined)
  const lines = allLines
    ? files.reduce(
        (sum, file) => ({
          added: sum.added + (file.added ?? 0),
          removed: sum.removed + (file.removed ?? 0)
        }),
        { added: 0, removed: 0 }
      )
    : undefined
  const labels = new Map(modules.map((mod) => [mod.id, mod.label]))
  const hidden = t('architecture.hiddenPath', '[Path omitted]')
  const fileStatus = new Map([
    ['added', t('components.rightSidebar.chatChanges.editAdded', 'Added')],
    ['renamed', t('components.rightSidebar.chatChanges.editRenamed', 'Renamed')],
    ['deleted', t('architecture.deleted', 'Deleted')],
    ['copied', t('architecture.fileCopied', 'Copied')],
    ['untracked', t('architecture.untracked', 'Untracked')]
  ])
  const changeRows: ReviewItem[] = files.map((file) => ({
    label:
      (file.oldPath !== undefined ? `${file.oldPath ?? hidden} → ` : '') + (file.path ?? hidden),
    code: true,
    file: file.status !== 'deleted' ? (file.path ?? undefined) : undefined,
    note: [
      ...file.owners.map((id) => labels.get(id)),
      file.status && fileStatus.get(file.status),
      file.unmapped ? t('architecture.noOwner', 'Unmapped') : undefined,
      file.otherSessions
        ? t('architecture.overlap', 'Also edited by {{count}} other sessions', {
            count: file.otherSessions
          })
        : undefined,
      file.added !== undefined && file.removed !== undefined
        ? `+${file.added} −${file.removed}`
        : undefined
    ]
      .filter(Boolean)
      .join(' · ')
  }))
  const routes: ReviewItem[] = modules.flatMap((mod) =>
    mod.routes.map((route) => ({
      label: route.labels.join(' → '),
      moduleId: mod.id,
      note: mod.direct ? t('architecture.alsoChanged', 'Also directly changed') : undefined,
      sources: route.via.map((edge) => edge.source)
    }))
  )
  const references: ReviewItem[] = report.references.map((ref) => ({
    label: ref.target,
    code: true,
    sources: [ref.source]
  }))
  const snapshotRows = snapshotContext(report, t)
  const sections: ReviewSection[] = [
    { title: t('architecture.directFiles', 'Changed files'), items: changeRows },
    {
      title: t('architecture.references', 'References to changed files'),
      items: references,
      hint: references.length
        ? undefined
        : t(
            'architecture.noReferences',
            'No specific imports are recorded for these paths. Check aliases and runtime bindings.'
          )
    },
    {
      title: t('architecture.routeReview', 'Caller paths to review'),
      items: routes,
      hint: routes.length
        ? t('architecture.direction', 'Arrows point from a caller to its dependency.')
        : t(
            'architecture.noCallers',
            'No upstream paths found in this snapshot. Other callers may exist.'
          )
    }
  ]
  const review: ReviewSection[] = [
    {
      title: t('architecture.relatedDelta', 'Related snapshot differences'),
      items: snapshotRows,
      hint: !comparison
        ? t(
            'architecture.noBaseline',
            'No earlier baseline is available. Save another snapshot to compare.'
          )
        : snapshotRows.length
          ? t(
              'architecture.attribution',
              'These differences touch the selected modules. Other edits or scan coverage can also explain them.'
            )
          : t(
              'architecture.noRelated',
              'No related module or dependency changes were identified between the two snapshots.'
            )
    },
    {
      title: t('architecture.suggestions', 'Suggested checks · not run'),
      items: recommendedChecks(report, t)
    }
  ]
  return {
    title,
    subtitle,
    description,
    facts,
    groups: groups.filter((group) => group.items.length),
    lines,
    sections,
    review,
    head: scope.head,
    warnings: reportWarnings(report, t),
    current: `${t('architecture.currentMap', 'Latest snapshot')} · ${snapshotLabel(snapshot, locale, t)}`,
    previous: comparison
      ? `${t('architecture.baseline', 'Baseline')} · ${snapshotLabel(
          comparison.baseline,
          locale,
          t
        )}`
      : undefined,
    conclusion: t(
      'architecture.estimate',
      'Module dependencies suggest review areas. Only file references identify specific imports.'
    )
  }
}

export type ImpactDocument = ReturnType<typeof impactDocument>
