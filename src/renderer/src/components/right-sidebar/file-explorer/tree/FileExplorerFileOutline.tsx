import { useEffect, useState } from 'react'
import { Braces, Loader2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { EditorOutlineSymbol } from '@/components/editor/codemirror/editor-outline-symbols'
import {
  getFileExplorerRowPadding,
  type FileExplorerRowLayout
} from '../../file-explorer-row-layout'
import type { readFileExplorerOutline } from './file-explorer-file-outline'
import type { TreeNode } from './file-explorer-types'

const MAX_VISIBLE_MEMBERS = 200

const loadFileExplorerOutline = () => import('./file-explorer-file-outline')

type Outline = NonNullable<Awaited<ReturnType<typeof readFileExplorerOutline>>>

export function FileExplorerFileOutline({
  layout,
  node,
  worktreeId,
  root,
  depth,
  onClose
}: {
  layout: FileExplorerRowLayout
  node: TreeNode
  worktreeId: string
  root: string
  depth: number
  onClose: () => void
}) {
  const t = useTranslate()
  const [outline, setOutline] = useState<Outline | null>()
  const [attempt, setAttempt] = useState(0)
  const [opening, setOpening] = useState(false)
  const [stale, setStale] = useState(false)
  useEffect(() => {
    let active = true
    void loadFileExplorerOutline()
      .then(({ readFileExplorerOutline }) =>
        readFileExplorerOutline(node, worktreeId, root, () => active)
      )
      .catch(() => null)
      .then((result) => {
        if (active) {
          setOutline(result)
        }
      })
    return () => {
      active = false
    }
  }, [node, worktreeId, root, attempt])

  function reload() {
    setStale(false)
    setOutline(undefined)
    setAttempt((value) => value + 1)
  }

  const rows = new Map<string, { symbol: EditorOutlineSymbol; depth: number }>()
  function collect(symbols: readonly EditorOutlineSymbol[], depth: number): boolean {
    for (const item of symbols) {
      const { name, kind, from, to, declaration } = item
      rows.set(JSON.stringify([depth, name, kind, from, to, declaration]), { symbol: item, depth })
      if (rows.size > MAX_VISIBLE_MEMBERS || collect(item.children, depth + 1)) {
        return true
      }
    }
    return false
  }
  collect(outline?.symbols ?? [], 0)
  const title = t('fileExplorerOutline.title', 'File Structure')
  const indentation = {
    paddingLeft: getFileExplorerRowPadding(depth, layout, 18)
  }
  return (
    <section
      aria-label={title}
      aria-busy={outline === undefined || opening}
      data-file-explorer-outline=""
      data-ignore-file-explorer-keys="true"
      className="pb-1"
    >
      <div
        className="flex min-h-6 items-center gap-1.5 pr-2 text-xs text-muted-foreground"
        style={indentation}
      >
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {outline === undefined && (
          <Loader2 className="size-3 animate-spin motion-reduce:animate-none" />
        )}
        <Button
          type="button"
          variant="ghost-muted"
          size="icon-xs"
          aria-label={t('fileExplorerOutline.hide', 'Hide File Structure')}
          onClick={onClose}
        >
          <X className="size-3" />
        </Button>
      </div>
      {(outline === null || stale) && (
        <div className="pr-2 text-xs text-muted-foreground" style={indentation}>
          <p role="status">
            {stale
              ? t(
                  'fileExplorerOutline.changed',
                  'The source changed. Reload its structure to continue.'
                )
              : t('fileExplorerOutline.unavailable', 'File structure is unavailable on this host.')}
          </p>
          <Button type="button" variant="ghost" size="xs" onClick={reload}>
            {t('fileExplorer.root.retry', 'Retry')}
          </Button>
        </div>
      )}
      {outline && !stale && (
        <>
          {!rows.size && (
            <p className="text-xs text-muted-foreground" style={indentation} role="status">
              {t('fileExplorerOutline.empty', 'No declarations found')}
            </p>
          )}
          <ul>
            {Array.from(rows)
              .slice(0, MAX_VISIBLE_MEMBERS)
              .map(([key, { symbol, depth: nesting }]) => (
                <li key={key}>
                  <Button
                    type="button"
                    variant="ghost-inset"
                    size="xs"
                    className="w-full min-w-0 justify-start"
                    style={{
                      paddingLeft: getFileExplorerRowPadding(
                        depth + Math.min(nesting, 8),
                        layout,
                        18
                      )
                    }}
                    disabled={opening}
                    title={symbol.name}
                    onClick={async () => {
                      setOpening(true)
                      const opened = await outline.open(symbol.declaration).catch(() => false)
                      setStale(!opened)
                      setOpening(false)
                    }}
                  >
                    <Braces aria-hidden="true" className="size-3 shrink-0 text-muted-foreground" />
                    <span className="truncate">{symbol.name}</span>
                  </Button>
                </li>
              ))}
          </ul>
          {rows.size > MAX_VISIBLE_MEMBERS && (
            <p className="text-xs text-muted-foreground" style={indentation}>
              {t('fileExplorerOutline.truncated', 'Showing the first {{count}} declarations', {
                count: MAX_VISIBLE_MEMBERS
              })}
            </p>
          )}
        </>
      )}
    </section>
  )
}
