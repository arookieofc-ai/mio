// @protected-copy scope=file
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { onRuntimeEnvironmentRevisionsPublished } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { subscribeRuntimeRpc } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { resolveEditorHost } from '@/lib/editor/file-operations/editor-language-host'
import {
  EditorContextFrame,
  type EditorContextPayload
} from '../../../../../shared/rpc-contract/editor/editor-context'
import { currentSourceFile, visibleEditor, type EditorAgentSource } from './editor-agent-source'
import { captureEditorContext } from './editor-context-snapshot'

import { useEditorFileProblems } from '../codemirror/editor-file-problems'
import { editorContextApproval, EDITOR_APPROVAL_MS } from './editor-context-approval'

type Pending = {
  id: string
  via: 'local-cli' | 'paired-cli'
  data: EditorContextPayload
  repeatable: boolean
  answer: (allow: boolean, remember?: boolean) => void
}

export function useEditorContextConnection(source: EditorAgentSource) {
  const t = useTranslate()
  const [enabled, setEnabled] = useState(false)
  const [ready, setReady] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [pending, setPending] = useState<Pending>()
  const unavailable = t(
    'editorAgent.unavailable',
    'Context requests unavailable. Check the workspace host and other editors.'
  )
  const refused = t('editorAgent.refused', 'Context not shared. Check the selection and try again.')

  useEffect(() => {
    setSharing(false)
    setPending(undefined)
    setReady(false)
    if (!enabled) {
      return
    }
    const target = resolveEditorHost(source.getContext())
    if (
      !target ||
      !currentSourceFile(source) ||
      (target.kind === 'environment' ? target.environmentId : null) !== source.environmentId
    ) {
      toast.info(unavailable)
      setEnabled(false)
      return
    }
    const worktree = toRuntimeWorktreeSelector(source.worktreeId)
    let active = true
    let requested: string | undefined
    let latestRequest: string | undefined
    let grant: ReturnType<typeof editorContextApproval>
    let timer: ReturnType<typeof setTimeout> | undefined

    function revoke() {
      clearTimeout(timer)
      grant = undefined
      setSharing(false)
    }
    function revalidate() {
      if (grant && !grant.matches(captureEditorContext(source, grant.scope))) {
        revoke()
      }
    }
    let stream: { unsubscribe: () => void } | undefined
    function stop() {
      if (active) {
        active = false
        revoke()
        setReady(false)
        setPending(undefined)
        setEnabled(false)
        stream?.unsubscribe()
      }
    }
    const fail = () => {
      if (active) {
        toast.info(unavailable)
        stop()
      }
    }
    const unsubscribe = useAppStore.subscribe((state, previous) => {
      if (state.activeWorktreeId !== source.worktreeId || !currentSourceFile(source, state)) {
        stop()
      } else if (state.openFiles !== previous.openFiles) {
        revalidate()
      }
    })
    const unsubscribeSelection = source.ranges.subscribe(() => {
      if (grant?.scope === 'selection') {
        revalidate()
      }
    })
    const unsubscribeProblems = useEditorFileProblems.subscribe((state, previous) => {
      if (
        grant?.scope === 'diagnostics' &&
        state.reports[source.viewId] !== previous.reports[source.viewId]
      ) {
        revalidate()
      }
    })
    const checkVisibility = () => {
      if (document.hidden || !visibleEditor(source)) {
        stop()
      }
    }
    document.addEventListener('visibilitychange', checkVisibility)
    const unsubscribePairings = onRuntimeEnvironmentRevisionsPublished(() => {
      if (source.environmentId && !currentSourceFile(source)) {
        stop()
      }
    })
    const visibility = new ResizeObserver(checkVisibility)
    visibility.observe(source.view.dom)
    void subscribeRuntimeRpc(
      target,
      'editor.contextConnect',
      { worktree, expectedRoot: source.root },
      {
        onClose: fail,
        onError: fail,
        onEvent(raw) {
          if (!active) {
            return
          }
          const frame = EditorContextFrame.safeParse(raw)
          if (!frame.success) {
            fail()
            return
          }
          const event = frame.data
          if (event.kind === 'ready') {
            setReady(true)
            return
          }
          if (event.kind === 'done') {
            if (requested === event.id) {
              requested = undefined
            }
            setPending((value) => (value?.id === event.id ? undefined : value))
            return
          }
          latestRequest = event.id
          requested = event.id
          const data = captureEditorContext(source, event.scope)
          const answer = (allow: boolean, remember = false) => {
            if (!active || requested !== event.id) {
              return
            }
            requested = undefined
            setPending(undefined)
            const current = allow && data ? captureEditorContext(source, event.scope) : null
            const share = current && JSON.stringify(current) === JSON.stringify(data) ? data : null
            if (!share) {
              revoke()
            }
            if (!data || (allow && !share)) {
              toast.info(refused)
            }
            void callRuntimeRpc<{ accepted: boolean }>(
              target,
              'editor.contextAnswer',
              { worktree, id: event.id, data: share },
              { wake: false, expectedEnvironmentPairingRevision: source.registration?.revision }
            )
              .then((result) => {
                if (!active || latestRequest !== event.id || !share) {
                  return
                }
                if (!result.accepted) {
                  revoke()
                  toast.info(refused)
                } else if (remember) {
                  grant = editorContextApproval(event, share)
                  if (grant) {
                    setSharing(true)
                    timer = setTimeout(revoke, EDITOR_APPROVAL_MS)
                    revalidate()
                  }
                }
              })
              .catch(fail)
          }
          if (grant?.allows(event, data)) {
            answer(true)
            return
          }
          revoke()
          if (data) {
            setPending({
              id: event.id,
              via: event.via,
              repeatable: Boolean(event.sessionId),
              data,
              answer
            })
          } else {
            answer(false)
          }
        }
      }
    )
      .then((opened) => {
        if (active) {
          stream = opened
        } else {
          opened.unsubscribe()
        }
      })
      .catch(fail)
    return () => {
      unsubscribe()
      unsubscribePairings()
      unsubscribeSelection()
      unsubscribeProblems()
      document.removeEventListener('visibilitychange', checkVisibility)
      clearTimeout(timer)
      visibility.disconnect()
      active = false
      stream?.unsubscribe()
    }
  }, [enabled, source, unavailable, refused])

  return { ready, pending, enabled, setEnabled, sharing }
}
