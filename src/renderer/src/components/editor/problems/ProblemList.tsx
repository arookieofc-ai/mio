import { MessageSquarePlus } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import {
  PROBLEMS_PAGE_SIZE,
  PROBLEM_SEVERITIES,
  type WorkspaceProblem
} from '../../../../../shared/rpc-contract/editor/openidea-problems'

type Entry = WorkspaceProblem & { runHandle?: string; task?: string }
export function ProblemList({
  page,
  busy,
  offset,
  setOffset,
  severity,
  setSeverity,
  askAgent,
  open
}: {
  page: { matching: number; items: Entry[] }
  busy: boolean
  offset: number
  setOffset: (offset: number) => void
  severity?: WorkspaceProblem['severity']
  setSeverity: (severity?: WorkspaceProblem['severity']) => void
  askAgent?: (entry: Entry) => void
  open: (entry: Entry) => void
}) {
  const t = useTranslate()
  const labels = {
    error: t('projectProblems.error', 'Error'),
    warning: t('projectProblems.warning', 'Warning'),
    info: t('projectProblems.info', 'Information'),
    hint: t('projectProblems.hint', 'Hint')
  }
  return (
    <>
      <Select
        value={severity ?? 'all'}
        onValueChange={(value) => setSeverity(PROBLEM_SEVERITIES.find((level) => level === value))}
      >
        <SelectTrigger
          className="w-fit"
          aria-label={t('projectProblems.filter', 'Filter by severity')}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{t('projectProblems.all', 'All severities')}</SelectItem>
          {Object.entries(labels).map(([value, label]) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {page.matching === 0 && (
        <p className="text-sm text-muted-foreground">
          {t('projectProblems.noMatch', 'No results with this severity.')}
        </p>
      )}
      <ul className="divide-y divide-border">
        {page.items.map((item) => (
          <li key={JSON.stringify([item.runHandle, item.index])} className="flex items-center">
            <Button
              variant="ghost"
              size="sm"
              className="h-auto min-w-0 flex-1 justify-start whitespace-normal text-left"
              disabled={busy}
              onClick={() => open(item)}
            >
              <span className="flex min-w-0 flex-col gap-1 py-2">
                <span className="max-w-full break-words text-sm">
                  <strong>{labels[item.severity]}</strong> · {item.message}
                </span>
                <span className="max-w-full break-all font-mono text-xs text-muted-foreground">
                  {item.relativePath ? `${item.relativePath}:` : ''}
                  {item.line}:{item.column} {item.source} {item.code}
                </span>
                {item.task && (
                  <span className="max-w-full break-words text-xs text-muted-foreground">
                    {item.task}
                  </span>
                )}
              </span>
            </Button>
            {askAgent && (
              <Button
                variant="ghost"
                size="icon-xs"
                disabled={busy}
                title={t('editorAgent.problems', 'Ask agent to fix diagnostics')}
                aria-label={t('editorAgent.problems', 'Ask agent to fix diagnostics')}
                onClick={() => askAgent(item)}
              >
                <MessageSquarePlus />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {page.matching > PROBLEMS_PAGE_SIZE && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="xs"
            variant="outline"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - PROBLEMS_PAGE_SIZE))}
          >
            {t('projectProblems.previous', 'Previous page')}
          </Button>
          <span className="text-xs tabular-nums">
            {offset + 1}–{Math.min(page.matching, offset + PROBLEMS_PAGE_SIZE)} / {page.matching}
          </span>
          <Button
            size="xs"
            variant="outline"
            disabled={offset + PROBLEMS_PAGE_SIZE >= page.matching}
            onClick={() => setOffset(offset + PROBLEMS_PAGE_SIZE)}
          >
            {t('projectProblems.next', 'Next page')}
          </Button>
        </div>
      )}
    </>
  )
}
