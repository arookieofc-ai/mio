import { useRef, useState } from 'react'
import { AlertCircle, AlertTriangle, ChevronDown, ChevronUp, Info } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import {
  PROBLEMS_PAGE_SIZE,
  type WorkspaceProblem
} from '../../../../../shared/rpc-contract/editor/openidea-problems'
import {
  useEditorFileProblems,
  type EditorFileProblemReport
} from '../codemirror/editor-file-problems'
import { ProblemList } from '../problems/ProblemList'
import { useEditorAgentViews } from '../agent/editor-agent-source'
import { runEditorAgentAction } from '../agent/editor-agent-actions'

export function FileProblemControls({ viewId }: { viewId: string }): React.JSX.Element | null {
  const report = useEditorFileProblems((s) => s.reports[viewId])
  return report ? <ProblemPopover key={viewId} viewId={viewId} report={report} /> : null
}

function ProblemPopover({ report, viewId }: { report: EditorFileProblemReport; viewId: string }) {
  const source = useEditorAgentViews((state) => state.views.get(viewId))
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [offset, setOffset] = useState(0)
  const [severity, setSeverity] = useState<WorkspaceProblem['severity']>()
  const jumped = useRef(false)

  const { error, warning, info, hint } = report.counts
  const other = info + hint
  const count = error + warning + other
  const matched = severity ? report.counts[severity] : count
  const pageOffset = Math.min(
    offset,
    Math.floor(Math.max(0, matched - 1) / PROBLEMS_PAGE_SIZE) * PROBLEMS_PAGE_SIZE
  )
  const items: WorkspaceProblem[] = []
  if (open) {
    let skipped = 0
    for (const [index, problem] of report.problems.entries()) {
      const { diagnostic } = problem
      if (severity && diagnostic.severity !== severity) {
        continue
      }
      if (skipped++ < pageOffset) {
        continue
      }
      items.push({
        index,
        relativePath: '',
        line: problem.line,
        column: problem.column,
        severity: diagnostic.severity,
        message: diagnostic.message,
        source: null,
        code: null
      })
      if (items.length === PROBLEMS_PAGE_SIZE) {
        break
      }
    }
  }
  const previous = t('ideProblems.previous', 'Previous problem')
  const next = t('ideProblems.next', 'Next problem')
  return (
    <div className="flex items-center">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-label={t('ideProblems.count', 'Problems in this file ({{count}})', { count })}
            aria-description={[
              `${t('auto.components.editor.codeIntelligence.errorsTitle', 'Errors')} ${error}`,
              `${t('auto.components.editor.codeIntelligence.warningsTitle', 'Warnings')} ${warning}`
            ].join(', ')}
          >
            {error > 0 && (
              <span className="inline-flex items-center gap-1 text-destructive">
                <AlertCircle aria-hidden="true" />
                {error}
              </span>
            )}
            {warning > 0 && (
              <span className="inline-flex items-center gap-1 text-status-warning">
                <AlertTriangle aria-hidden="true" />
                {warning}
              </span>
            )}
            {other > 0 && (
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <Info aria-hidden="true" />
                {other}
              </span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          collisionPadding={8}
          aria-label={t('ideProblems.title', 'Problems in this file')}
          wheelScroll
          className="w-80 max-w-[calc(100vw-2rem)]"
          onCloseAutoFocus={(event) => {
            if (jumped.current) {
              jumped.current = false
              event.preventDefault()
            }
          }}
        >
          <div className="scrollbar-sleek max-h-[min(15rem,var(--radix-popover-content-available-height,15rem))] space-y-2 overflow-y-auto overscroll-contain p-2">
            <ProblemList
              page={{ matching: matched, items }}
              busy={false}
              offset={pageOffset}
              setOffset={setOffset}
              severity={severity}
              setSeverity={(value) => {
                setSeverity(value)
                setOffset(0)
              }}
              askAgent={
                source
                  ? (problem) => {
                      if (useEditorFileProblems.getState().reports[viewId] === report) {
                        jumped.current = runEditorAgentAction(
                          source,
                          'problems',
                          undefined,
                          problem.index
                        )
                        setOpen(false)
                      }
                    }
                  : undefined
              }
              open={(problem) => {
                jumped.current = report.jump(problem.index)
                if (jumped.current) {
                  setOpen(false)
                }
              }}
            />
          </div>
        </PopoverContent>
      </Popover>
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        title={previous}
        aria-label={previous}
        aria-keyshortcuts="Shift+F8"
        onClick={() => report.move(-1)}
      >
        <ChevronUp aria-hidden="true" />
      </Button>
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        title={next}
        aria-label={next}
        aria-keyshortcuts="F8"
        onClick={() => report.move(1)}
      >
        <ChevronDown aria-hidden="true" />
      </Button>
    </div>
  )
}
