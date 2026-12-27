import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Download,
  FileSearch,
  History,
  ListTree,
  Navigation,
  RefreshCw
} from 'lucide-react'
import { WorkspaceToolEntry } from '../tools/WorkspaceToolEntry'
import { LanguageServiceUsageList } from '../tools/LanguageServiceUsageList'
import type { OpenIdeaEditorContext } from '@/lib/editor/file-operations/editor-language-host'
import { useTranslate } from '@/i18n/use-translate'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { Button } from '../../ui/button'
import { cn } from '@/lib/class-names'
import { useCodeIntelligenceStore } from '@/store/code-intelligence/use-code-intelligence-store'
import { FileProblemControls } from './FileProblemControls'
import { TextTooltip } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { formatKeybindingList } from '../../../../../shared/keybindings/formatting'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'

export function EditorLspStatusControls({
  viewId,
  context,
  language,
  onOpenOutline,
  onGoToDefinition,
  onFindReferences,
  onOpenFileHistory,
  onOpenRecentLocations
}: {
  viewId: string
  context: OpenIdeaEditorContext
  language: string
  onOpenOutline: () => void
  onGoToDefinition: () => void
  onFindReferences: () => void
  onOpenFileHistory: () => void
  onOpenRecentLocations: () => void
}): React.JSX.Element {
  const t = useTranslate()

  const canGoBack = useCodeIntelligenceStore((s) => s.canGoBack)
  const canGoForward = useCodeIntelligenceStore((s) => s.canGoForward)
  const navigateBack = useCodeIntelligenceStore((s) => s.navigateBack)
  const navigateForward = useCodeIntelligenceStore((s) => s.navigateForward)
  const platform = getShortcutPlatform()
  const navigateLabel = t('auto.components.editor.codeIntelligence.navigateMenuTitle', 'Navigate')
  const outlineTitle = `${t(
    'auto.components.editor.codeIntelligence.fileStructureOutlineTitle',
    'File Structure / Outline (Ctrl+F12)'
  ).replace(/\s*\([^)]*\)\s*$/, '')} (${formatKeybindingList(['Mod+F12'], platform)})`
  return (
    <div className="relative flex items-center gap-1">
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        disabled={!canGoBack}
        title={t(
          'auto.components.editor.codeIntelligence.navigateBackTitle',
          'Navigate Back (Alt+Left)'
        )}
        onClick={() => navigateBack()}
      >
        <ArrowLeft className="size-3.5" />
      </Button>
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        disabled={!canGoForward}
        title={t(
          'auto.components.editor.codeIntelligence.navigateForwardTitle',
          'Navigate Forward (Alt+Right)'
        )}
        onClick={() => navigateForward()}
      >
        <ArrowRight className="size-3.5" />
      </Button>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button type="button" size="xs" variant="ghost" aria-label={navigateLabel}>
            <Navigation className="size-3" />
            <span>{navigateLabel}</span>
            <ChevronDown className="size-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" sideOffset={4}>
          <DropdownMenuItem onSelect={onGoToDefinition}>
            <Navigation className="size-3.5" />
            {t('auto.components.editor.codeIntelligence.goToDefinition', 'Go to Definition')}
            <DropdownMenuShortcut>{formatKeybindingList(['Mod+B'], platform)}</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onFindReferences}>
            <FileSearch className="size-3.5" />
            {t('auto.components.editor.codeIntelligence.findReferences', 'Find References')}
            <DropdownMenuShortcut>
              {formatKeybindingList(['Shift+F12'], platform)}
            </DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onOpenRecentLocations}>
            <ListTree className="size-3.5" />
            {t('ideRecentLocations.title', 'Recent Locations')}
            <DropdownMenuShortcut>
              {formatKeybindingList(['Mod+Shift+F12'], platform)}
            </DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onOpenFileHistory}>
            <History className="size-3.5" />
            {t('ideFileHistory.title', 'Local History…')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        title={outlineTitle}
        onClick={onOpenOutline}
      >
        <ListTree className="size-3.5" />
      </Button>

      <FileProblemControls viewId={viewId} />

      <WorkspaceToolEntry context={context} kind="languageServer" language={language}>
        <NativeLanguageServers workspaceRoot={context.workspaceRoot} language={language} />
      </WorkspaceToolEntry>
    </div>
  )
}

function NativeLanguageServers({
  workspaceRoot,
  language
}: {
  workspaceRoot: string | null
  language: string
}) {
  const t = useTranslate()
  const [serversOpen, setServersOpen] = useState(false)
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const runtimeStatusByServer = useCodeIntelligenceStore((s) => s.runtimeStatusByServer)
  const serverStatuses = useCodeIntelligenceStore((s) => s.serverStatuses)
  const installingServerId = useCodeIntelligenceStore((s) => s.installingServerId)
  const refreshServerStatuses = useCodeIntelligenceStore((s) => s.refreshServerStatuses)
  const installServer = useCodeIntelligenceStore((s) => s.installServer)

  useEffect(() => {
    void refreshServerStatuses(workspaceRoot)
  }, [refreshServerStatuses, workspaceRoot])

  useEffect(() => {
    if (!serversOpen) {
      return
    }
    const onPointerDown = (e: PointerEvent): void => {
      if (e.target instanceof Node && !popoverRef.current?.contains(e.target)) {
        setServersOpen(false)
      }
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    const stop = installWindowVisibilityInterval({
      run: () => void refreshServerStatuses(workspaceRoot),
      intervalMs: 5_000,
      slowWhileUnfocused: true
    })
    return () => {
      stop()
      window.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [serversOpen, refreshServerStatuses, workspaceRoot])

  const runtimeEntries = Object.values(runtimeStatusByServer)
  const liveReady = runtimeEntries.find((r) => r.status === 'ready')
  const liveStarting = runtimeEntries.find((r) => r.status === 'starting')
  const runningId =
    liveReady?.serverId ?? serverStatuses.find((s) => s.status === 'running')?.id ?? null
  const available = runningId !== null || serverStatuses.some((s) => s.status !== 'missing')
  const busy = installingServerId !== null

  return (
    <>
      <Button
        type="button"
        size="xs"
        variant="ghost"
        title={t(
          'auto.components.editor.codeIntelligence.languageIntelligenceTitle',
          'Language Intelligence ({{language}})',
          { language }
        )}
        onClick={() => {
          void refreshServerStatuses(workspaceRoot)
          setServersOpen((o) => !o)
        }}
      >
        <Cpu
          className={cn(
            'size-3',
            runningId
              ? 'text-status-success'
              : liveStarting
                ? 'text-status-warning'
                : available
                  ? 'text-primary'
                  : 'text-muted-foreground'
          )}
        />
        <span className="text-[11px]">
          {runningId ??
            (liveStarting
              ? `${liveStarting.serverId}...`
              : t('auto.components.editor.codeIntelligence.sourceLsp', 'LSP'))}
        </span>
      </Button>

      {serversOpen ? (
        <div
          ref={popoverRef}
          className="fixed right-4 bottom-12 z-50 w-96 max-w-[calc(100vw-24px)] rounded-lg border border-border bg-popover p-2.5 text-popover-foreground shadow-xl"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold">
              {t(
                'auto.components.editor.codeIntelligence.languageServersTitle',
                'Language Servers'
              )}
            </span>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              title={t(
                'auto.components.editor.codeIntelligence.refreshStatusTitle',
                'Refresh status'
              )}
              onClick={() => void refreshServerStatuses(workspaceRoot)}
            >
              <RefreshCw className="size-3" />
            </Button>
          </div>
          <div className="scrollbar-sleek max-h-[60vh] divide-y divide-border/50 overflow-y-auto rounded border border-border/70 bg-background/60">
            {serverStatuses.map((srv) => {
              const isMissing = srv.status === 'missing'
              const installingThis = installingServerId === srv.id
              return (
                <div
                  key={srv.id}
                  className="flex items-center justify-between gap-2 px-2 py-1.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2
                        className={cn(
                          'size-3 shrink-0',
                          srv.status === 'running' || !isMissing
                            ? 'text-status-success'
                            : 'text-muted-foreground/50'
                        )}
                      />
                      <span className="truncate font-medium">{srv.displayName}</span>
                      <span className="rounded bg-muted px-1 py-0 text-[10px] text-muted-foreground">
                        {srv.status}
                      </span>
                    </div>
                    <TextTooltip text={srv.path ?? srv.installHint}>
                      <div className="mt-0.5 truncate pl-4 font-mono text-[10px] text-muted-foreground">
                        {srv.path ?? srv.installHint}
                      </div>
                    </TextTooltip>
                    <LanguageServiceUsageList services={srv.usage} />
                  </div>
                  {srv.canInstall && isMissing ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void installServer(srv.id, workspaceRoot)}
                    >
                      <Download className="size-3" />
                      {installingThis
                        ? t(
                            'auto.components.editor.codeIntelligence.installingAction',
                            'Installing...'
                          )
                        : t('auto.components.editor.codeIntelligence.installAction', 'Install')}
                    </Button>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
      ) : null}
    </>
  )
}
