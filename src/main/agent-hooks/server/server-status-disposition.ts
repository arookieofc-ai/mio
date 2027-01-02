import { createHash } from 'node:crypto'

import { readHookProcessVerdict } from '../../../shared/agent-hook-listener/presence/agent-hook-owner-presence'
import {
  addBoundedSetEntry,
  trimBoundedCollection
} from '../../../shared/collections/bounded-collection'
import { isNewTurnEvent } from '../../../shared/agent-hook-listener/provider-event-routing'
import { CLOSED_AGENT_STATUS_PANE_KEYS_MAX, RETIRED_PANE_FENCES_MAX } from './server-constants'
import type {
  AgentStatusDispositionEvent,
  RetiredPaneAlias,
  RetiredPaneFence
} from './server-types'
import { AgentHookServerCodexQuestionSkip } from './server-codex-question-skip'

export abstract class AgentHookServerStatusDisposition extends AgentHookServerCodexQuestionSkip {
  protected getAgentStatusDisposition(
    paneKey: string,
    event?: AgentStatusDispositionEvent
  ): 'accept' | 'restart' | 'suppress' {
    const ownerPaneKey = this.resolvePaneKeyAlias(paneKey)
    const paneRetired =
      this.closedAgentStatusPaneKeys.has(paneKey) ||
      this.closedAgentStatusPaneKeys.has(ownerPaneKey)
    const retirementFence = this.retiredPaneFencesByKey.get(ownerPaneKey)
    if (
      paneRetired &&
      event?.source === 'omp' &&
      retirementFence?.aliases.some(
        ({ physicalPaneKey, entry }) =>
          this.retiredPaneFencesByKey.get(physicalPaneKey) !== retirementFence ||
          this.retiredPaneFencesByKey.get(entry.stablePaneKey) !== retirementFence
      )
    ) {
      return 'suppress'
    }
    if (!paneRetired) {
      const tokenFence = this.restartedStatusLaunchTokenHashByPaneKey.get(ownerPaneKey)
      const processRooted =
        tokenFence !== undefined &&
        (event?.processRooted === true ||
          (event?.localProcess !== undefined &&
            readHookProcessVerdict(this.state, this.state.lastStatusByPaneKey.get(ownerPaneKey), {
              paneKey: ownerPaneKey,
              process: event.localProcess
            }) === 'root'))
      // Live SessionStart re-fences a deferred retirement; recurring prompts could revive a stale owner.
      if (
        event?.hookEventName === 'SessionStart' &&
        event.isReplay !== true &&
        tokenFence !== undefined
      ) {
        const startedLaunchToken = event.launchToken?.trim()
        if (startedLaunchToken) {
          this.restartedStatusLaunchTokenHashByPaneKey.set(ownerPaneKey, {
            hash: createHash('sha256').update(startedLaunchToken).digest('hex')
          })
          return 'accept'
        }
        // A manually-started (tokenless) session lifts a restart fence when rooted or on rootless hosts; never lift a foreign-owner fence.
        if (
          !tokenFence.allowRetainedOwner &&
          (processRooted || event.rootEvidenceUnavailable === true)
        ) {
          this.restartedStatusLaunchTokenHashByPaneKey.delete(ownerPaneKey)
          return 'accept'
        }
      }
      if (event && tokenFence) {
        if (event.processNewTurn === true) {
          // Admit the run without lifting the fence: argv carries no token, so stale hooks stay fenced.
          return !tokenFence.allowRetainedOwner || event.retainedLaunchTokenHash === tokenFence.hash
            ? 'accept'
            : 'suppress'
        }
        const launchToken = event.launchToken?.trim()
        if (
          !launchToken &&
          event.isReplay !== true &&
          processRooted &&
          !tokenFence.allowRetainedOwner
        ) {
          this.restartedStatusLaunchTokenHashByPaneKey.delete(ownerPaneKey)
          return 'accept'
        }
        const tokenHash =
          event.retainedLaunchTokenHash ??
          (launchToken ? createHash('sha256').update(launchToken).digest('hex') : undefined)
        if (tokenHash !== tokenFence.hash) {
          return 'suppress'
        }
      }
      return 'accept'
    }
    // Reusable panes revive on provider boundaries; older missing sources and future unknown sources need distinct fallbacks.
    const isNewTurn =
      event?.source !== undefined
        ? event.opensTurn === true || isNewTurnEvent(event.source, event.hookEventName)
        : typeof event?.rawSource === 'string' && event.rawSource.trim().length > 0
          ? // Unknown providers may use any boundary; false revival expires, but permanent suppression strands the pane.
            true
          : event?.rawSource === undefined
            ? // Older relays omit source; retain their literal boundary fallback.
              event?.hookEventName === 'UserPromptSubmit' || event?.hookEventName === 'SessionStart'
            : false
    // OpenCode MessagePart carries mid-session prompts; mimo-code has no SessionStart.
    const freshOpenCodeFamilyPrompt =
      (event?.source === 'opencode' || event?.source === 'mimo-code') &&
      event.hookEventName === 'MessagePart' &&
      event.hasExplicitPrompt === true
    // Fence the revived status by launch token without restoring retired orchestration authority.
    if (
      (isNewTurn || freshOpenCodeFamilyPrompt || event?.processNewTurn === true) &&
      event?.isReplay !== true
    ) {
      this.closedAgentStatusPaneKeys.delete(paneKey)
      this.closedAgentStatusPaneKeys.delete(ownerPaneKey)
      const launchToken = event?.launchToken?.trim()
      if (launchToken) {
        this.restartedStatusLaunchTokenHashByPaneKey.set(ownerPaneKey, {
          hash: createHash('sha256').update(launchToken).digest('hex')
        })
      } else {
        this.restartedStatusLaunchTokenHashByPaneKey.delete(ownerPaneKey)
      }
      return 'restart'
    }
    return 'suppress'
  }

  protected takeRetiredPaneRestartId(paneKey: string): string | undefined {
    const fence = this.retiredPaneFencesByKey.get(paneKey)
    const id = fence?.retirementIdsByPaneKey[paneKey]
    if (fence) {
      fence.retirementIdsByPaneKey = {}
    }
    return id
  }

  protected recordRetiredPaneFence(
    paneKeys: ReadonlySet<string>,
    aliases: readonly RetiredPaneAlias[],
    retirementId?: string
  ): void {
    const retirementIdsByPaneKey: Record<string, string> = {}
    if (retirementId) {
      for (const key of paneKeys) {
        retirementIdsByPaneKey[key] = retirementId
      }
    }
    const fence: RetiredPaneFence = { paneKeys: [...paneKeys], aliases, retirementIdsByPaneKey }
    for (const key of paneKeys) {
      // Refresh insertion order so only the oldest fences are evicted.
      this.retiredPaneFencesByKey.delete(key)
      this.retiredPaneFencesByKey.set(key, fence)
    }
    trimBoundedCollection(this.retiredPaneFencesByKey, RETIRED_PANE_FENCES_MAX)
  }

  protected markPaneClosedForAgentStatus(paneKey: string): void {
    addBoundedSetEntry(this.closedAgentStatusPaneKeys, paneKey, CLOSED_AGENT_STATUS_PANE_KEYS_MAX)
  }
}
