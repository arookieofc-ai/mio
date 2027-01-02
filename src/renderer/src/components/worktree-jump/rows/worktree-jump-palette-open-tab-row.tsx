import type React from 'react'
import { FileText, MessageSquare, SquareTerminal } from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { BrowserFavicon } from '@/components/browser-pane/describe-page/browser-favicon'
import { getPaletteHostBadge } from '@/components/cmd-j/palette-host-badge'
import { PaletteRecentTabStatusDot } from '@/components/cmd-j/palette-live-status'
import { formatPaletteSessionAge } from '@/components/cmd-j/palette-session-age'
import { CommandItem } from '@/components/ui/command'
import { useTranslate } from '@/i18n/use-translate'
import { resolvePaletteRepoForWorktree } from '@/lib/workspace/search/palette-repo-resolution'
import { isEditorTabContentType } from '@/store/slices/editor/tabs/editor-tab-content-type'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { WorktreeJumpPaletteController } from '../use-worktree-jump-palette-controller'
import type { OpenTabPaletteItem } from '../worktree-jump-palette-model'
import {
  PaletteHostBadgeChip,
  PaletteLocationChip,
  PaletteOpenTabPrimaryLine,
  PaletteRowShortcutBadge
} from './worktree-jump-palette-row-content'

function openTabIcon(entry: OpenTabPaletteItem, controller: WorktreeJumpPaletteController) {
  if (entry.type === 'browser-page') {
    return <BrowserFavicon faviconUrl={entry.result.faviconUrl} className="size-3.5" />
  }
  const { contentType, occupantAgent } = entry.result
  const recentRow = controller.recentTabRowByItem.get(entry) ?? null
  const Icon =
    contentType === 'terminal'
      ? SquareTerminal
      : contentType === 'agent-session'
        ? MessageSquare
        : FileText
  const fallback = occupantAgent ? (
    <span className="inline-flex" data-agent-icon={occupantAgent} aria-hidden="true">
      <AgentIcon agent={occupantAgent} size={14} />
    </span>
  ) : (
    <Icon className="size-3.5" aria-hidden="true" />
  )
  return <PaletteRecentTabStatusDot row={recentRow} fallback={fallback} />
}

export function WorktreeJumpPaletteOpenTabRow({
  entry,
  renderKey,
  controller
}: {
  entry: OpenTabPaletteItem
  renderKey: string
  controller: WorktreeJumpPaletteController
}): React.JSX.Element {
  const t = useTranslate()
  const { type, result } = entry
  const worktree = controller.resolveWorktree(result.worktreeId, result.executionHostId)
  const repo = worktree
    ? resolvePaletteRepoForWorktree(worktree, controller.repoMap, controller.repoByHostIdentity)
    : undefined
  const hostBadge = getPaletteHostBadge(
    result.executionHostId ?? (repo && getRepoExecutionHostId(repo)),
    controller.hostOptions,
    controller.hostFilterActive
  )
  const icon = openTabIcon(entry, controller)
  const sessionAge = formatPaletteSessionAge(
    result.lastActiveAt ?? null,
    controller.paletteNowMs,
    t
  )
  const isCurrentTab = type === 'browser-page' ? result.isCurrentPage : result.isCurrentTab
  const elidePathHead =
    type === 'browser-page' ||
    (type === 'workspace-tab' && isEditorTabContentType(result.contentType))
  const typeAliasMatches = type === 'browser-page' ? undefined : result.typeAliasMatches

  return (
    <CommandItem
      value={renderKey}
      onSelect={() => controller.handleSelectItem(entry)}
      shape="palette-row"
    >
      <div className="flex h-5 w-4 shrink-0 items-center justify-center self-start text-muted-foreground/85">
        {icon}
      </div>
      <div className="min-w-0 flex-1 overflow-hidden">
        <div className="flex items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1 overflow-hidden">
            <PaletteOpenTabPrimaryLine
              title={result.title}
              titleRanges={result.titleRanges}
              secondaryText={result.secondaryText}
              secondaryRanges={result.secondaryRanges}
              secondaryMatches={result.secondaryMatches}
              elideSecondaryPathHead={elidePathHead}
              sessionAge={sessionAge}
              leadingBadges={
                isCurrentTab || result.isCurrentWorktree ? (
                  <span className="shrink-0 self-center rounded-[6px] border border-border/60 bg-background/45 px-1.5 py-px text-[9px] font-medium leading-normal text-muted-foreground/88">
                    {isCurrentTab
                      ? t('auto.components.WorktreeJumpPalette.52404f8096', 'Current Tab')
                      : t('auto.components.WorktreeJumpPalette.c5081f2814', 'Current Worktree')}
                  </span>
                ) : null
              }
            />
            {typeAliasMatches?.length ? (
              <span className="sr-only">
                {typeAliasMatches.map((match) => match.text).join(', ')}
              </span>
            ) : null}
          </div>
          <div className="flex min-w-0 max-w-[40%] items-center justify-end gap-1.5">
            <PaletteHostBadgeChip badge={hostBadge} />
            <PaletteLocationChip
              repoName={repo?.displayName ?? result.repoName}
              repoRanges={result.repoRanges}
              repoColor={repo?.badgeColor}
              worktreeName={result.worktreeName}
              worktreeRanges={result.worktreeRanges}
            />
            <PaletteRowShortcutBadge
              index={controller.recentTabShortcutIndexByItem.get(entry)}
              modifierKeys={controller.digitShortcutModifiers}
            />
          </div>
        </div>
      </div>
    </CommandItem>
  )
}
