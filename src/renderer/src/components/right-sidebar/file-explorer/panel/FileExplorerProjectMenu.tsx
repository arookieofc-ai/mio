import { useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { ChevronDown, FileSearch, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import type { RightSidebarExplorerView } from '../../../../../../shared/ui-chrome/ui-chrome-types'

export function useFileExplorerProjectView({
  repoName,
  view,
  shellRef,
  viewportRef,
  hasNameFilter,
  clearFilter
}: {
  repoName: string
  view: RightSidebarExplorerView
  shellRef: RefObject<HTMLDivElement | null>
  viewportRef: RefObject<HTMLDivElement | null>
  hasNameFilter: boolean
  clearFilter: () => void
}) {
  const t = useTranslate()
  const islands = useAppStore((s) => s.settings?.workbenchLayout !== 'classic')
  const selectView = useAppStore((s) => s.setRightSidebarExplorerView)
  const [filterOpen, setFilterOpen] = useState(false)
  const [openFiles, setOpenFiles] = useState(false)
  const [libraries, setLibraries] = useState(false)
  const focusAfterMenu = useRef<RightSidebarExplorerView | null>(null)

  function showSearch(next: RightSidebarExplorerView): void {
    setFilterOpen(next === 'files')
    selectView(next)
  }

  function selectSearch(next: RightSidebarExplorerView): void {
    focusAfterMenu.current = next
    showSearch(next)
  }

  function closeSearch(): void {
    clearFilter()
    setFilterOpen(false)
    if (view === 'search') {
      selectView('files')
    }
    requestAnimationFrame(() => viewportRef.current?.focus({ preventScroll: true }))
  }

  const menu = islands && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="inlineChip" className="min-w-0 max-w-full">
          <span className="truncate">
            {t('auto.components.right.sidebar.AiVaultPanelControls.project', 'Project')}
          </span>
          <ChevronDown className="size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        onCloseAutoFocus={(event) => {
          const target = focusAfterMenu.current
          if (target) {
            event.preventDefault()
            focusAfterMenu.current = null
            shellRef.current
              ?.querySelector<HTMLInputElement>(`[data-explorer-query-input="${target}"]`)
              ?.focus({ preventScroll: true })
          }
        }}
      >
        <DropdownMenuLabel>
          <span className="block max-w-64 truncate">{repoName}</span>
        </DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => selectSearch('files')}>
          <FileSearch />
          {t('auto.components.right.sidebar.FileExplorerNameFilter.26fb73c6e3', 'Find files')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => selectSearch('search')}>
          <Search />
          {t(
            'auto.components.right.sidebar.FileExplorerToolbar.c1f3f3ec70',
            'Search file contents'
          )}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem checked={openFiles} onCheckedChange={setOpenFiles}>
          {t('fileExplorer.openFiles', 'Open Files')}
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem checked={libraries} onCheckedChange={setLibraries}>
          {t('ideLibraries.section', 'External Libraries')}
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
  const hidden = islands && view === 'files' && !filterOpen && !hasNameFilter
  return {
    islands,
    menu,
    showOpenFiles: !islands || openFiles,
    showLibraries: !islands || libraries,
    showFilter: hidden ? () => flushSync(() => setFilterOpen(true)) : undefined,
    search: {
      view,
      hidden,
      onSelectView: showSearch,
      onClose: islands && !hidden ? closeSearch : undefined
    }
  }
}
