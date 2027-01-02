import { useCallback, useMemo, useState } from 'react'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import type { NativeChatDiffTarget } from '../../../../../../shared/native-chat/tools/native-chat-turn-diffs'
import {
  requestChatDiffReveal,
  useFocusedChatTurnDiffs
} from '@/store/native-chat/chat-turn-diffs-focus'
import type { ChatTurnDiffSessionRecord } from '@/store/native-chat/chat-turn-diffs-store'
import {
  aggregateChatSessionFiles,
  filterChatChangeFiles,
  type ChatChangesViewMode
} from './chat-changes-projection'
import { openChatChangedFile } from './open-chat-changed-file'
import { useChatDiffTimelineState } from './use-chat-diff-timeline-state'

const EMPTY_EXPANDED_STATE: { tabId: string | null; keys: ReadonlySet<string> } = {
  tabId: null,
  keys: new Set()
}

function resolveTurnKeyForMode(
  record: ChatTurnDiffSessionRecord,
  requestedTurnKey: string | null
): string | null {
  if (record.turnOrder.length === 0) {
    return null
  }
  if (requestedTurnKey && record.turnDiffs.has(requestedTurnKey)) {
    return requestedTurnKey
  }
  return record.latestTurnKey ?? record.turnOrder.at(-1) ?? null
}

export function useChatChangesView({
  worktreeId,
  worktreePath,
  filterQuery: externalFilterQuery,
  onFilterQueryChange
}: {
  worktreeId: string | null
  worktreePath: string | null
  filterQuery?: string
  onFilterQueryChange?: (query: string) => void
  showInlineFilter?: boolean
  emptyHint?: string
}) {
  useUiLanguageRevision()
  const { tabId, chatTitle, record, hasChatTab } = useFocusedChatTurnDiffs(worktreeId, true)

  const [localFilterQuery, setLocalFilterQuery] = useState('')
  const [inlineFilterExpanded, setInlineFilterExpanded] = useState(false)
  const filterQuery = externalFilterQuery ?? localFilterQuery
  const handleFilterChange = useCallback(
    (value: string) => {
      if (onFilterQueryChange) {
        onFilterQueryChange(value)
      } else {
        setLocalFilterQuery(value)
      }
    },
    [onFilterQueryChange]
  )

  const [userViewChoice, setUserViewChoice] = useState<{
    mode: ChatChangesViewMode
    turnKey: string | null
  }>({
    mode: 'current-turn',
    turnKey: null
  })

  const { mode: viewMode, turnKey: requestedTurnKey } = userViewChoice

  const [expandedFilesState, setExpandedFilesState] = useState(EMPTY_EXPANDED_STATE)
  const expandedFiles =
    expandedFilesState.tabId === tabId ? expandedFilesState.keys : EMPTY_EXPANDED_STATE.keys
  const toggleFile = useCallback(
    (expandKey: string) => {
      setExpandedFilesState((current) => {
        const base = current.tabId === tabId ? current.keys : EMPTY_EXPANDED_STATE.keys
        const next = new Set(base)
        if (next.has(expandKey)) {
          next.delete(expandKey)
        } else {
          next.add(expandKey)
        }
        return { tabId, keys: next }
      })
    },
    [tabId]
  )

  const rootPath =
    record?.fileLinkContext?.pathBase ?? record?.fileLinkContext?.worktreePath ?? worktreePath
  const fileLinkContext = record?.fileLinkContext ?? null

  const timelineState = useChatDiffTimelineState({ record, tabId, filterQuery, rootPath, viewMode })

  const activeTurnKey = useMemo(
    () => (record ? resolveTurnKeyForMode(record, requestedTurnKey) : null),
    [record, requestedTurnKey]
  )
  const activeTurnIndex = record && activeTurnKey ? record.turnOrder.indexOf(activeTurnKey) : -1
  const activeTurnDiff =
    record && activeTurnKey ? (record.turnDiffs.get(activeTurnKey) ?? null) : null
  const activeTurnMeta =
    record && activeTurnKey ? (record.turnMetaByKey.get(activeTurnKey) ?? null) : null

  const currentTurnFiles = useMemo(
    () =>
      activeTurnDiff ? filterChatChangeFiles(activeTurnDiff.files, filterQuery, rootPath) : [],
    [activeTurnDiff, filterQuery, rootPath]
  )

  const sessionFiles = useMemo(() => {
    if (!record || viewMode !== 'session') {
      return []
    }
    return filterChatChangeFiles(aggregateChatSessionFiles(record, rootPath), filterQuery, rootPath)
  }, [filterQuery, record, rootPath, viewMode])

  const handleOpenFile = useCallback(
    (filePath: string) => {
      openChatChangedFile(filePath, fileLinkContext)
    },
    [fileLinkContext]
  )

  const handleReveal = useCallback(
    (target: NativeChatDiffTarget, turnKey?: string) => {
      if (!tabId) {
        return
      }
      requestChatDiffReveal(tabId, target, turnKey)
    },
    [tabId]
  )

  const selectMode = useCallback(
    (mode: ChatChangesViewMode) => {
      setUserViewChoice({
        mode,
        turnKey: activeTurnKey
      })
    },
    [activeTurnKey]
  )

  const stepTurn = useCallback(
    (delta: -1 | 1) => {
      if (!record || activeTurnIndex < 0) {
        return
      }
      const nextTurnKey = record.turnOrder[activeTurnIndex + delta]
      if (!nextTurnKey) {
        return
      }
      setUserViewChoice({
        mode: 'current-turn',
        turnKey: nextTurnKey
      })
    },
    [activeTurnIndex, record]
  )

  const handleToggleCurrentTurnFile = useCallback(
    (filePath: string) => {
      if (!activeTurnKey) {
        return
      }
      toggleFile(`${activeTurnKey}\0${filePath}`)
    },
    [activeTurnKey, toggleFile]
  )

  const handleRevealCurrentTurn = useCallback(
    (target: NativeChatDiffTarget) => {
      handleReveal(target, activeTurnKey ?? undefined)
    },
    [activeTurnKey, handleReveal]
  )

  const handleToggleSessionFile = useCallback(
    (filePath: string) => {
      toggleFile(`session\0${filePath}`)
    },
    [toggleFile]
  )

  const handleRevealSession = useCallback(
    (target: NativeChatDiffTarget) => {
      const turnKey = record?.turnOrder.find((key) =>
        record.turnDiffs
          .get(key)
          ?.files.some((file) => file.edits.some((edit) => edit.target === target))
      )
      handleReveal(target, turnKey)
    },
    [handleReveal, record]
  )

  return {
    record,
    hasChatTab,
    inlineFilterExpanded,
    setInlineFilterExpanded,
    filterQuery,
    handleFilterChange,
    viewMode,
    expandedFiles,
    toggleFile,
    ...timelineState,
    rootPath,
    fileLinkContext,
    activeTurnKey,
    activeTurnIndex,
    activeTurnMeta,
    currentTurnFiles,
    sessionFiles,
    handleOpenFile,
    handleReveal,
    selectMode,
    stepTurn,
    handleToggleCurrentTurnFile,
    handleRevealCurrentTurn,
    handleToggleSessionFile,
    handleRevealSession,
    chatTitle
  }
}
