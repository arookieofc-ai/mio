import { ProblemList } from './ProblemList'
import { useTranslate } from '@/i18n/use-translate'
import type {
  ProblemsPage,
  WorkspaceProblem
} from '../../../../../shared/rpc-contract/editor/openidea-problems'
type Severity = WorkspaceProblem['severity']
export function ProblemResults(props: {
  page: ProblemsPage
  busy: boolean
  offset: number
  setOffset: (value: number) => void
  severity?: Severity
  setSeverity: (value?: Severity) => void
  open: (index: number) => void
}) {
  const { page, open } = props
  const t = useTranslate()
  const status =
    page.state === 'cancelled'
      ? t('projectProblems.cancelled', 'Inspection cancelled')
      : page.state === 'cancelling'
        ? t('projectProblems.cancelling', 'Cancelling…')
        : page.state === 'running'
          ? t('projectProblems.progress', 'Inspecting files ({{done}}/{{total}})', {
              done: page.done,
              total: page.total
            })
          : page.state === 'error'
            ? t('projectProblems.failed', 'Inspection failed')
            : t('projectProblems.finished', 'Inspection finished')
  const { summary } = page
  return (
    <section className="flex min-w-0 flex-col gap-2 border-t border-border pt-3">
      <p role="status" className="text-sm">
        {status} ·{' '}
        {t('projectProblems.count', 'Problems found: {{count}}', { count: page.problems })}
      </p>
      {page.error && (
        <p role="alert" className="break-words text-sm text-destructive">
          {page.error}
        </p>
      )}
      {summary && (
        <p className="text-xs text-muted-foreground">
          {t(
            'projectProblems.coverage',
            'Files inspected: {{files}} · Skipped: {{skipped}} · Failed: {{failed}}',
            { files: summary.files, skipped: summary.skipped, failed: summary.failed }
          )}
        </p>
      )}
      {summary && !summary.files && !summary.cancelled && (
        <p className="text-sm">
          {t('projectProblems.noCoverage', 'No files were inspected by a language server.')}
        </p>
      )}
      {page.stored < page.problems && (
        <p className="text-xs text-muted-foreground">
          {t('projectProblems.limit', 'Available results: {{stored}} of {{total}}', {
            stored: page.stored,
            total: page.problems
          })}
        </p>
      )}
      {page.stored > 0 && (
        <ProblemList
          page={page}
          busy={props.busy}
          offset={props.offset}
          setOffset={props.setOffset}
          severity={props.severity}
          setSeverity={props.setSeverity}
          open={(item) => open(item.index)}
        />
      )}
    </section>
  )
}
