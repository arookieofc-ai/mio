import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import {
  getPaletteWorktreeIdentity,
  isPaletteCurrentWorktree,
  resolvePaletteRepoForWorktree
} from '../../workspace/search/palette-repo-resolution'
import { getActiveSimulatorTabId } from './simulator-palette-active-tab'
import { searchOpenTabPalette } from '../../workspace/search/palette/search-open-tab-palette'
import { buildPaletteTabDocument } from '../../../../../shared/palette-match/tab-document'
import {
  buildOpenTabPaletteResult,
  mapPaletteMatchedTexts,
  NO_TAB_MATCH_RANGES,
  openTabPaletteMatchFields
} from '../../workspace/search/palette/open-tab-palette-result'
import {
  resolveWorktreeBranchLabel,
  resolveWorktreeDisplayName
} from '../../workspace/display/worktree-default-display-name'
import {
  createPaletteSearchContext,
  compareEmptyQueryPaletteResults as compareEmptyQueryResults,
  maxValidPaletteActivityTimestamp,
  type PaletteSearchContext
} from '../../../../../shared/palette-match/palette-ranking'
import {
  findAmbiguousWorktreeIds,
  findDuplicateIds,
  getUnifiedTabPaletteExecutionHostId,
  isUnifiedTabOwnedByWorktree
} from '../../workspace/ownership/unified-tab-host-ownership'
import type {
  BuildSearchableSimulatorTabsOptions,
  SearchableSimulatorTab,
  SimulatorPaletteSearchResult
} from './simulator-palette-search-types'

import { formatSimulatorTabLabel } from '../tabs/simulator-tab-label'
import type { Translate } from '../../../i18n/use-translate'

export { OPEN_TAB_PALETTE_QUERY_MAX_BYTES as SIMULATOR_PALETTE_QUERY_MAX_BYTES } from '../../workspace/search/palette/search-open-tab-palette'

// Keep type aliases searchable but undisplayed; the icon already identifies emulator rows without redundant secondary text.
export const SIMULATOR_TYPE_SEARCH_ALIASES = [
  'mobile emulator tab',
  'mobile emulator',
  'ios simulator',
  'emulator'
] as const

export function simulatorPaletteTabTitle(tab: Tab, t?: Translate): string {
  return formatSimulatorTabLabel(tab.label, t)
}

function baseResult(
  entry: SearchableSimulatorTab,
  context: PaletteSearchContext,
  t?: Translate
): SimulatorPaletteSearchResult {
  return {
    ...buildOpenTabPaletteResult(
      entry,
      {
        kind: 'simulator-tab',
        resourceIds: [entry.tab.id],
        executionHostId: getUnifiedTabPaletteExecutionHostId(entry.tab, entry.worktree),
        title: simulatorPaletteTabTitle(entry.tab, t),
        // The smartphone icon identifies the tab, so the row needs no fixed secondary text.
        secondaryText: '',
        isCurrentTab: entry.isCurrentTab,
        lastActiveAt: maxValidPaletteActivityTimestamp([
          entry.tab.lastFocusedAt,
          entry.tab.createdAt
        ])
      },
      context
    ),
    tabId: entry.tab.id,
    groupId: entry.tab.groupId,
    typeAliasMatches: [],
    isCurrentTab: entry.isCurrentTab
  }
}

export function buildSearchableSimulatorTabs(
  {
    worktrees,
    ownershipWorktrees,
    repoMap,
    repoMapByHostIdentity,
    worktreeOrder,
    unifiedTabsByWorktree,
    activeGroupIdByWorktree,
    groupsByWorktree,
    activeWorktreeId,
    activeWorkspaceExecutionHostId,
    activeTabType
  }: BuildSearchableSimulatorTabsOptions,
  t?: Translate
): SearchableSimulatorTab[] {
  const entries: SearchableSimulatorTab[] = []
  const ambiguousWorktreeIds = findAmbiguousWorktreeIds(ownershipWorktrees ?? worktrees)
  for (const worktree of worktrees) {
    const repoName =
      resolvePaletteRepoForWorktree(worktree, repoMap, repoMapByHostIdentity)?.displayName ?? ''
    const worktreeSortIndex =
      worktreeOrder.get(getPaletteWorktreeIdentity(worktree)) ??
      worktreeOrder.get(worktree.id) ??
      Number.MAX_SAFE_INTEGER
    const activeUnifiedTabId = getActiveSimulatorTabId({
      worktreeId: worktree.id,
      worktreeHostId: worktree.hostId,
      worktreeRuntimeOwnerEnvironmentId: worktree.runtimeOwnerEnvironmentId,
      activeWorktreeId,
      activeWorkspaceExecutionHostId,
      activeTabType,
      activeGroupId: activeGroupIdByWorktree[worktree.id],
      groups: groupsByWorktree[worktree.id]
    })
    const tabs = unifiedTabsByWorktree[worktree.id] ?? []
    const duplicateTabIds = findDuplicateIds(tabs)
    for (const tab of tabs) {
      if (
        duplicateTabIds.has(tab.id) ||
        tab.contentType !== 'simulator' ||
        !isUnifiedTabOwnedByWorktree(tab, worktree, ambiguousWorktreeIds)
      ) {
        continue
      }
      entries.push({
        tab,
        worktree,
        repoName,
        worktreeSortIndex,
        // Use unified tab selection; terminal activeTabId cannot identify split-group emulator activation.
        isCurrentTab: activeUnifiedTabId === tab.id,
        isCurrentWorktree: isPaletteCurrentWorktree(
          worktree,
          activeWorktreeId,
          activeWorkspaceExecutionHostId
        ),
        document: buildPaletteTabDocument({
          id: tab.id,
          title: simulatorPaletteTabTitle(tab, t),
          secondaryTexts: [],
          worktreeName: resolveWorktreeDisplayName(worktree),
          branch: resolveWorktreeBranchLabel(worktree),
          repoName,
          typeAliases: SIMULATOR_TYPE_SEARCH_ALIASES
        })
      })
    }
  }
  return entries
}

export function searchSimulatorTabs(
  entries: readonly SearchableSimulatorTab[],
  query: string,
  options: { context?: PaletteSearchContext; fieldMode?: 'all' | 'omnibox' } = {},
  t?: Translate
): SimulatorPaletteSearchResult[] {
  const context = options.context ?? createPaletteSearchContext(Date.now())
  return searchOpenTabPalette(entries, query, options, compareEmptyQueryResults, (entry, match) => {
    if (!match) {
      return baseResult(entry, context, t)
    }
    const alias =
      match.typeAlias !== null ? SIMULATOR_TYPE_SEARCH_ALIASES[match.typeAlias.index] : undefined
    return {
      ...baseResult(entry, context, t),
      ...openTabPaletteMatchFields(match),
      // Alias ranges index search-only text; the icon explains the match, so never highlight them on the row.
      typeAliasMatch: alias
        ? { text: alias, ranges: match.typeAlias?.ranges ?? NO_TAB_MATCH_RANGES }
        : null,
      typeAliasMatches: mapPaletteMatchedTexts(
        match.typeAliasMatches,
        SIMULATOR_TYPE_SEARCH_ALIASES
      )
    }
  })
}
