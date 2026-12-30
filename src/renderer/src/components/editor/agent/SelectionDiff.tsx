// @protected-copy scope=file
import { useMemo } from 'react'
import { diffLines } from 'diff'
import { useTranslate } from '@/i18n/use-translate'

function selectionChanges(before: string, after: string) {
  const parts = diffLines(before, after, { maxEditLength: 1024, timeout: 25 }) ?? [
    { value: before, removed: true, added: false },
    { value: after, removed: false, added: true }
  ]
  let offset = 0
  return parts.map((part) => {
    const start = offset
    offset += part.value.length
    return { ...part, start }
  })
}

export function SelectionDiff({ before, after }: { before: string; after: string }) {
  const t = useTranslate()
  const changes = useMemo(() => selectionChanges(before, after), [before, after])
  return (
    <pre className="scrollbar-sleek max-h-72 min-h-8 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border font-mono text-xs">
      {changes.map(({ value, added, removed, start }) => (
        <span
          key={start}
          className={
            added
              ? 'block bg-[var(--diff-added-background)] px-2'
              : removed
                ? 'block bg-[var(--diff-removed-background)] px-2'
                : 'block px-2'
          }
        >
          {value.replace(/\n$/, '').replace(/^/gm, added ? '+ ' : removed ? '− ' : '  ')}
          {(added || removed) &&
            !value.endsWith('\n') &&
            before.endsWith('\n') !== after.endsWith('\n') && (
              <span className="block text-muted-foreground">
                \\ {t('editorAgent.eol', 'No newline at end of selection')}
              </span>
            )}
        </span>
      ))}
    </pre>
  )
}
