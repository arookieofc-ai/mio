import { useCallback, useEffect } from 'react'
import type React from 'react'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import type {
  GitBranchChangeEntry,
  GitDiffResult
} from '../../../../../../shared/git/diff/git-diff-compare-types'
import type { GitStatusEntry } from '../../../../../../shared/git/status/git-status-types'
import type { DiffSection } from '../../diff/sections/diff-section-types'
import { getLargeDiffRenderLimit } from '../../../../../../shared/source-control/diff/large-diff-render-limit'
import {
  getStoredTextDiffContent,
  getStoredTextDiffResult
} from '../../diff/large-files/large-diff-section-content'
import { removeDiffSectionMeasuredHeight } from '../../diff/sections/diff-section-height-cache'
import type { CombinedDiffEntrySet } from '../resolve-changes/use-combined-diff-entry-set'
import { fetchCombinedDiffSection } from './fetch-combined-diff-section'
import {
  getDiffSectionLoadErrorMessage,
  getDiffSectionLoadErrorResult
} from './combined-diff-section-load-timeout'
import { getInitialCombinedDiffSectionLoadIndices } from './combined-diff-initial-section-load'
import { hasUnsavedEdit, isUnchangedDiffSectionReload } from './combined-diff-section-load-state'
import { isRetiredIndexPin, takeIndexPin } from './combined-diff-index-pin'
import type { CombinedDiffSectionLoadRegistry } from './combined-diff-section-load-registry'
import { acquireCombinedDiffSectionOperation } from './combined-diff-section-connection'
import type { CombinedDiffLoadRequest } from './combined-diff-load-scheduler'
import { useAppStore } from '@/store'

export function useCombinedDiffSectionLoader({
  entrySet,
  file,
  generation,
  registry,
  sectionCount,
  setSectionHeights,
  setSections
}: {
  entrySet: CombinedDiffEntrySet
  file: OpenFile
  generation: number
  registry: CombinedDiffSectionLoadRegistry
  sectionCount: number
  setSectionHeights: React.Dispatch<React.SetStateAction<Record<number, number>>>
  setSections: React.Dispatch<React.SetStateAction<DiffSection[]>>
}): {
  loadSection: (index: number) => void
  loadDeferredSection: (index: number) => void
} {
  const {
    allEntries,
    branchCompare,
    commitCompare,
    commitEntries,
    entrySignature,
    isAllMode,
    isBranchMode,
    isCommitMode,
    renderableBranchEntries,
    uncommittedEntries
  } = entrySet
  const {
    deferredLoadRequestsRef,
    generationRef,
    loadSchedulerRef,
    loadSectionRef,
    loadedIndicesRef,
    loadingIndicesRef,
    pendingIndexOidReloadsRef,
    pendingWakeIndicesRef,
    requestSectionReloadRef,
    sectionLoadTokensRef,
    sectionsRef,
    supersededLoadIndicesRef
  } = registry

  const loadSectionNow = useCallback(
    async (index: number) => {
      if (sectionsRef.current[index]?.loadOnDemand && !deferredLoadRequestsRef.current.has(index)) {
        return
      }
      deferredLoadRequestsRef.current.delete(index)
      const section = sectionsRef.current[index]
      if (
        hasUnsavedEdit(section) ||
        loadedIndicesRef.current.has(index) ||
        loadingIndicesRef.current.has(index)
      ) {
        return
      }
      const indexPins = pendingIndexOidReloadsRef.current
      const indexPin = takeIndexPin(indexPins, index, false)
      // A member select, deferred open or Retry wakes its own section's read exactly once.
      const wakeWslDistro = pendingWakeIndicesRef.current.delete(index)
      // Continuations keep a pin left by a mid-flight status request; explicit requests cleared it.
      const reloadAgain = (): void => requestSectionReloadRef.current(index, indexPins.get(index))

      const gen = generationRef.current
      const loadToken = sectionLoadTokensRef.current.get(index) ?? 0
      const entries: (GitStatusEntry | GitBranchChangeEntry)[] = isAllMode
        ? allEntries
        : isBranchMode
          ? renderableBranchEntries
          : isCommitMode
            ? commitEntries
            : uncommittedEntries
      const entry = entries[index]
      if (!entry) {
        return
      }
      const readLiveStatus = () => useAppStore.getState().gitStatusByWorktree[file.worktreeId]
      // A pin retired before the read (commit, unstage) would only fetch a body the settle check discards.
      if (isRetiredIndexPin(sectionsRef.current[index], readLiveStatus, entry, indexPin)) {
        supersededLoadIndicesRef.current.delete(index)
        loadedIndicesRef.current.add(index)
        return
      }
      loadingIndicesRef.current.add(index)

      let result: GitDiffResult
      let operation: ReturnType<typeof acquireCombinedDiffSectionOperation> | undefined
      let error: string | undefined
      try {
        operation = acquireCombinedDiffSectionOperation(file, entry.path)
        const loaded = await fetchCombinedDiffSection({
          branchCompare,
          commitCompare,
          entry,
          file,
          isAllMode,
          isBranchMode,
          isCommitMode,
          operation,
          wakeWslDistro
        })
        result = loaded.result
        operation = loaded.operation
      } catch (err) {
        error = getDiffSectionLoadErrorMessage(err)
        result = getDiffSectionLoadErrorResult()
      }

      if (generationRef.current !== gen) {
        // Generation reset already cleared the set; a newer load may now own this index.
        return
      }
      loadingIndicesRef.current.delete(index)
      try {
        operation?.assertCurrent()
      } catch {
        return
      }
      const invalidatedMidFlight = (sectionLoadTokensRef.current.get(index) ?? 0) !== loadToken
      // A pinned refetch may be discarded at settle, so a first load keeps its body as the fallback.
      const keepsFirstBody = !sectionsRef.current[index]?.diffResult && indexPins.has(index)
      if (invalidatedMidFlight && !keepsFirstBody && !supersededLoadIndicesRef.current.has(index)) {
        // Refetch once at settlement after mid-flight invalidation rather than racing a duplicate load.
        supersededLoadIndicesRef.current.add(index)
        reloadAgain()
        return
      }
      // Sustained writes can invalidate every fetch; commit after one discard and refetch again to avoid starving visible updates.
      supersededLoadIndicesRef.current.delete(index)
      // User edits outrank incoming disk content.
      if (hasUnsavedEdit(sectionsRef.current[index])) {
        loadedIndicesRef.current.add(index)
        return
      }
      if (invalidatedMidFlight) {
        queueMicrotask(reloadAgain)
      }
      if (isRetiredIndexPin(sectionsRef.current[index], readLiveStatus, entry, indexPin)) {
        loadedIndicesRef.current.add(index)
        return
      }
      const largeDiffRenderLimit =
        !error && result.kind === 'text'
          ? (result.largeDiffRenderLimit ??
            getLargeDiffRenderLimit({
              originalContent: result.originalContent,
              modifiedContent: result.modifiedContent
            }))
          : null
      const storedContent = getStoredTextDiffContent(result, largeDiffRenderLimit)
      const storedResult = getStoredTextDiffResult(result, largeDiffRenderLimit)
      loadedIndicesRef.current.add(index)
      const current = sectionsRef.current[index]
      // Identical revalidation must not swap Monaco models or remeasure an unchanged row.
      const wasShowingContent = current !== undefined && !current.loading
      if (
        wasShowingContent &&
        isUnchangedDiffSectionReload(current, {
          diffResult: storedResult,
          error,
          largeDiffRenderLimit,
          originalContent: storedContent.originalContent,
          modifiedContent: storedContent.modifiedContent
        })
      ) {
        const provenanceChanged =
          JSON.stringify(current.operation?.provenance) !== JSON.stringify(operation?.provenance)
        // Persist the loaded index while retaining unchanged bodies and their models.
        setSections((prev) => {
          try {
            operation?.assertCurrent()
          } catch {
            return prev
          }
          // An accepted reload, unchanged or not, is the refresh a stale baseline waits for.
          return prev.map((section, i) =>
            i === index && !hasUnsavedEdit(section) && (provenanceChanged || section.baselineStale)
              ? { ...section, operation, baselineStale: undefined }
              : section
          )
        })
        return
      }
      if (wasShowingContent) {
        setSectionHeights((prev) => removeDiffSectionMeasuredHeight(prev, index))
      }
      setSections((prev) => {
        try {
          operation?.assertCurrent()
        } catch {
          return prev
        }
        return prev.map((s, i) =>
          i === index && !hasUnsavedEdit(s)
            ? {
                ...s,
                diffResult: storedResult,
                operation,
                originalContent: storedContent.originalContent,
                modifiedContent: storedContent.modifiedContent,
                loading: false,
                error,
                largeDiffRenderLimit,
                baselineStale: undefined,
                // Changed content needs a fresh generation because model paths otherwise retain the old snapshot.
                contentGeneration: wasShowingContent
                  ? (s.contentGeneration ?? 0) + 1
                  : s.contentGeneration
              }
            : s
        )
      })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      branchCompare?.baseOid,
      branchCompare?.headOid,
      branchCompare?.mergeBase,
      allEntries,
      commitCompare?.commitOid,
      commitCompare?.parentOid,
      commitEntries,
      file.filePath,
      file.runtimeEnvironmentId,
      file.worktreeId,
      isAllMode,
      isBranchMode,
      isCommitMode,
      renderableBranchEntries,
      uncommittedEntries
    ]
  )
  loadSectionRef.current = loadSectionNow

  const loadSection = useCallback(
    (index: number, options: CombinedDiffLoadRequest = { viewportOnly: true }) => {
      if (sectionsRef.current[index]?.collapsed || sectionsRef.current[index]?.loadOnDemand) {
        return
      }
      loadSchedulerRef.current.request(index, options)
    },
    [loadSchedulerRef, sectionsRef]
  )

  const loadDeferredSection = useCallback(
    (index: number): void => {
      const section = sectionsRef.current[index]
      if (!section?.loadOnDemand) {
        return
      }
      deferredLoadRequestsRef.current.add(index)
      pendingWakeIndicesRef.current.add(index)
      setSections((prev) =>
        prev.map((item, itemIndex) =>
          itemIndex === index ? { ...item, loadOnDemand: false, loading: true } : item
        )
      )
      loadSchedulerRef.current.request(index)
    },
    [deferredLoadRequestsRef, loadSchedulerRef, pendingWakeIndicesRef, sectionsRef, setSections]
  )

  useEffect(() => {
    // Queue initial rows deterministically so viewport loading cannot depend on IntersectionObserver delivery.
    const currentSections = sectionsRef.current
    for (let index = 0; index < currentSections.length; index += 1) {
      if (currentSections[index]?.loading && loadedIndicesRef.current.has(index)) {
        loadedIndicesRef.current.delete(index)
      }
    }

    const initialIndices = getInitialCombinedDiffSectionLoadIndices({
      sectionCount: currentSections.length,
      loadedIndices: loadedIndicesRef.current
    })

    for (const index of initialIndices) {
      if (!currentSections[index]?.collapsed) {
        loadSection(index, { viewportOnly: false })
      }
    }
  }, [entrySignature, generation, loadSection, loadedIndicesRef, sectionCount, sectionsRef])

  return { loadSection, loadDeferredSection }
}
