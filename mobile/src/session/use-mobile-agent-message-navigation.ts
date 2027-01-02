import { botGroupRouteHref } from '../bots/bot-group-room-host'
import type { MobileSessionController } from './use-mobile-session-controller'
import type { useWorkspaceExecutionHost } from '../navigation/workspace-execution-host'
import { useCallback, useMemo, useRef } from 'react'
import { useHostUpdateToast } from '../host-update-notice/HostUpdateNotice'
import { recomputeOn } from '../hooks/recompute-on'
import { useFocusEffect } from 'expo-router'
import type { AgentMessageSource } from '../../../src/shared/agent-session/journal/agent-session-message-source'
import {
  structuredSessionOpenFailure,
  type StructuredSessionOpenFailure
} from '../../../src/shared/agent-session/view/open-structured-agent-session'
import { mobileStructuredSessionOpenMessage } from './native-chat/agent-session/mobile-structured-session-open-message'
import { openMobileStructuredSession } from './native-chat/agent-session/open-mobile-structured-session'
import { openMobileAgentMessageTerminal } from './tabs/mobile-agent-message-terminal'
import { chatPaneKey } from '../../../src/shared/agent-session/view/structured-agent-session-projection'

export function useMobileAgentMessageNavigation(
  controller: MobileSessionController,
  executionHost: ReturnType<typeof useWorkspaceExecutionHost>
) {
  const {
    client,
    hostId,
    worktreeId,
    activeSessionTab,
    showToast,
    activeSessionTabIdRef,
    selectedSessionTabIdRef,
    sessionTabsRef,
    pendingSelectionRef
  } = controller
  const sourceKey = JSON.stringify([hostId, executionHost, worktreeId, activeSessionTab?.id])
  const navigate = useCallback(
    (senderWorktreeId: string, paneKey: string) => {
      const execution = executionHost ? `&executionHost=${encodeURIComponent(executionHost)}` : ''
      controller.router.push(
        `/h/${encodeURIComponent(hostId)}/session/${encodeURIComponent(senderWorktreeId)}?paneKey=${encodeURIComponent(paneKey)}${execution}`
      )
    },
    [controller.router, hostId, executionHost]
  )
  // A chat only a newer Mio on this computer reopens says so as the shared update line.
  const hostUpdateLine = useHostUpdateToast().message
  const scope = useRef<{ active: boolean; attempt?: { key: string } }>({ active: false })
  useFocusEffect(
    useMemo(
      () =>
        recomputeOn([client, navigate, sourceKey], () => () => {
          const visit = { active: true }
          scope.current = visit
          return () => {
            visit.active = false
          }
        }),
      [client, navigate, sourceKey]
    )
  )
  return useCallback(
    (from: AgentMessageSource, sender: AgentMessageSource['senders'][number]) => {
      const visit = scope.current
      if (!visit.active) {
        return
      }
      const generation = client?.getGeneration?.()
      const messageIds =
        from.orchestration?.message === 'mail-notice'
          ? from.orchestration.messages
              .filter((message) => message.from === sender.party.address)
              .map((message) => message.messageId)
          : []
      const key = JSON.stringify([generation, sender.party, messageIds])
      if (visit.attempt?.key === key) {
        return
      }
      const sourceId = activeSessionTabIdRef.current
      if (
        !pendingSelectionRef.current &&
        sourceId &&
        sessionTabsRef.current.some((tab) => tab.id === sourceId)
      ) {
        selectedSessionTabIdRef.current = sourceId
      }
      const selected = selectedSessionTabIdRef.current
      const pending = pendingSelectionRef.current
      const attempt = { key }
      visit.attempt = attempt
      const current = () =>
        visit.active &&
        scope.current === visit &&
        visit.attempt === attempt &&
        client?.getGeneration?.() === generation &&
        selectedSessionTabIdRef.current === selected &&
        pendingSelectionRef.current === pending
      const failure = (outcome: StructuredSessionOpenFailure) => {
        if (current()) {
          showToast(
            mobileStructuredSessionOpenMessage(
              outcome.reason,
              sender.name ?? '',
              outcome.surface,
              outcome.workspaceKind,
              hostUpdateLine
            ),
            3000
          )
        }
      }
      const deadline = Date.now() + 15_000
      void (async () => {
        if (!client || client.getState() !== 'connected') {
          failure({ reason: 'unreachable', beforeEffects: false })
          return
        }
        const known = sessionTabsRef.current.find(
          (tab) => tab.type === 'agent-session' && tab.sessionId === sender.party.mioSessionId
        )
        const result = await openMobileStructuredSession({
          client,
          current: () => current() && Date.now() < deadline,
          source: {
            kind: 'sender',
            party: sender.party,
            displayName: sender.name ?? undefined,
            messageIds,
            ...(known?.type === 'agent-session'
              ? {
                  fallback: { sessionId: known.sessionId, worktreeId, agent: known.agent }
                }
              : {})
          }
        })
        if (!current()) {
          return
        }
        if (Date.now() >= deadline) {
          failure({ reason: 'unreachable', beforeEffects: false })
          return
        }
        if (result.kind === 'room') {
          controller.router.push(
            botGroupRouteHref(hostId, result.groupId, executionHost, result.threadId)
          )
        } else if (result.kind === 'opened') {
          navigate(result.target.worktreeId, chatPaneKey(result.target.sessionId))
        } else if (result.kind === 'terminal') {
          const destination = await openMobileAgentMessageTerminal(
            client,
            result.handle,
            current,
            deadline
          )
          if ('failure' in destination) {
            failure(destination.failure)
          } else if (current()) {
            navigate(destination.worktreeId, destination.paneKey)
          }
        } else if (result.kind === 'failed') {
          failure(result.failure)
        }
      })()
        .catch((error) => failure(structuredSessionOpenFailure(error)))
        .finally(() => {
          if (visit.attempt === attempt) {
            visit.attempt = undefined
          }
        })
    },
    [
      client,
      controller.router,
      executionHost,
      hostId,
      hostUpdateLine,
      navigate,
      showToast,
      worktreeId,
      activeSessionTabIdRef,
      selectedSessionTabIdRef,
      sessionTabsRef,
      pendingSelectionRef
    ]
  )
}
