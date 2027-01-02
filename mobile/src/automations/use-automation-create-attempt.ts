import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import type { MobileAutomationRow } from './automation-reply-schema'
import type { AutomationDraft } from './automation-draft'
import type { AutomationTargets } from './automation-target-inventory'
import {
  discardAutomationEditorDraft,
  loadAutomationEditorDraft,
  loadAutomationEditorDraftEdits
} from './automation-editor-draft-row'
import {
  draftEditsConflict,
  existingEditsRelativeTo,
  mergeReconciledDraft
} from './automation-create-reconcile'
import {
  resolvePendingCreate,
  submitAutomationCreate,
  type PendingCreate,
  type SubmittedAutomationCreate
} from './automation-create-submission'

export type AutomationCreateDraftConflict = {
  key: string
  row: MobileAutomationRow
  replace: () => void
  keepExisting: () => void
  dismiss: () => void
}

function createDraftConflict(
  latest: PendingCreate,
  conflictKey: string,
  actions: {
    resolvePending: () => PendingCreate | null
    isCreating: () => boolean
    draftKey: (automationId?: string) => string
    onSettle: (target: PendingCreate, initialDraft?: AutomationDraft) => void
    onKeepExisting: (row: MobileAutomationRow) => void
    onDismiss: (key: string) => void
  }
): AutomationCreateDraftConflict {
  let handled = false
  return {
    key: conflictKey,
    row: latest.saved,
    replace: () => {
      if (handled) {
        return
      }
      handled = true
      const confirmed = actions.resolvePending()
      if (!confirmed) {
        actions.onDismiss('')
        return
      }
      if (!confirmed.changed) {
        actions.onSettle(confirmed, undefined)
        return
      }
      const editKey = actions.draftKey(confirmed.saved.automation.id)
      void loadAutomationEditorDraftEdits(editKey).then((existingEdits) => {
        if (existingEdits === undefined || !actions.isCreating()) {
          actions.onDismiss('')
          return
        }
        const rechecked = actions.resolvePending()
        if (!rechecked || rechecked.saved.automation.id !== confirmed.saved.automation.id) {
          actions.onDismiss('')
          return
        }
        const existing = existingEditsRelativeTo(editKey, rechecked.baseline, existingEdits)
        actions.onSettle(
          rechecked,
          rechecked.changed
            ? mergeReconciledDraft(rechecked.baseline, existing, rechecked.changes)
            : undefined
        )
      })
    },
    keepExisting: () => {
      if (handled) {
        return
      }
      handled = true
      actions.onKeepExisting(latest.saved)
    },
    dismiss: () => {
      if (handled) {
        return
      }
      handled = true
      actions.onDismiss(conflictKey)
    }
  }
}

export function useAutomationCreateAttempt(
  catalog: {
    rows: readonly MobileAutomationRow[]
    isCurrentSnapshot: () => boolean
    revision?: number
  },
  creating: boolean,
  onReconcile: (
    row: MobileAutomationRow,
    initialDraft?: AutomationDraft,
    openExisting?: boolean
  ) => void,
  // The draft row key for New (omitted id) or an existing automation (id).
  draftKey: (automationId?: string) => string
) {
  const { rows, isCurrentSnapshot, revision: snapshotRevision } = catalog
  const formKey = draftKey()
  const attempt = useRef<SubmittedAutomationCreate | null>(null)
  const latestDraft = useRef<AutomationDraft | null>(null)
  const reconcileSeq = useRef(0)
  const dismissedConflictKey = useRef<string | null>(null)
  const [reconcileTrigger, setReconcileTrigger] = useState(0)
  const [conflict, setConflict] = useState<AutomationCreateDraftConflict | null>(null)
  const observeDraft = useCallback((draft: AutomationDraft) => {
    latestDraft.current = draft
  }, [])
  const resolvePending = useEffectEvent(() =>
    resolvePendingCreate(
      rows,
      creating,
      isCurrentSnapshot,
      formKey,
      attempt.current,
      latestDraft.current
    )
  )
  const settle = useEffectEvent((target: PendingCreate, initialDraft?: AutomationDraft) => {
    if (target.submitted) {
      target.submitted.affirmed = true
    }
    attempt.current = null
    dismissedConflictKey.current = null
    setConflict(null)
    discardAutomationEditorDraft(formKey)
    if (creating) {
      onReconcile(target.saved, initialDraft)
    }
  })
  const isCreating = useEffectEvent(() => creating)
  const reconcile = useEffectEvent(() => {
    const pending = resolvePending()
    if (!pending) {
      setConflict((current) => (current ? null : current))
      return
    }
    if (!pending.changed) {
      reconcileSeq.current += 1
      settle(pending, undefined)
      return
    }
    // Edits made since stay in the closed form until it is opened.
    if (!creating) {
      return
    }
    const token = ++reconcileSeq.current
    const editKey = draftKey(pending.saved.automation.id)
    void loadAutomationEditorDraftEdits(editKey).then((existingEdits) => {
      if (token !== reconcileSeq.current || existingEdits === undefined) {
        return
      }
      const latest = resolvePending()
      if (!latest || !creating || latest.saved.automation.id !== pending.saved.automation.id) {
        return
      }
      if (!latest.changed) {
        settle(latest, undefined)
        return
      }
      const existing = existingEditsRelativeTo(editKey, latest.baseline, existingEdits)
      if (!existing || !draftEditsConflict(existing, latest.changes, latest.baseline)) {
        settle(latest, mergeReconciledDraft(latest.baseline, existing, latest.changes))
        return
      }
      const conflictKey = `${latest.saved.automation.id}:${latest.creationKey}`
      if (dismissedConflictKey.current === conflictKey) {
        return
      }
      const nextConflict = createDraftConflict(latest, conflictKey, {
        resolvePending,
        isCreating,
        draftKey,
        onSettle: settle,
        onKeepExisting: (saved) => {
          dismissedConflictKey.current = null
          setConflict(null)
          onReconcile(saved, undefined, true)
        },
        onDismiss: (key) => {
          dismissedConflictKey.current = key || null
          setConflict(null)
        }
      })
      setConflict((current) =>
        current && current.key === conflictKey && current.row === latest.saved
          ? current
          : nextConflict
      )
    })
  })
  useEffect(() => {
    if (!creating) {
      dismissedConflictKey.current = null
      setConflict((current) => (current ? null : current))
    }
    reconcile()
    return () => {
      reconcileSeq.current += 1
    }
  }, [rows, creating, formKey, snapshotRevision, reconcileTrigger])
  useEffect(() => {
    let shown = true
    void loadAutomationEditorDraft(formKey).then(() => {
      if (shown) {
        reconcile()
      }
    })
    return () => {
      shown = false
    }
  }, [formKey])
  const activeConflict =
    creating && conflict && rows.some((entry) => entry.automation.id === conflict.row.automation.id)
      ? conflict
      : null
  return {
    conflict: activeConflict,
    observeDraft,
    reset: () => {
      attempt.current = null
      latestDraft.current = null
      dismissedConflictKey.current = null
      reconcileSeq.current += 1
      setConflict(null)
    },
    submit: (
      client: RpcClient,
      draft: AutomationDraft,
      untouched: AutomationDraft,
      targets: AutomationTargets,
      capabilities: readonly string[],
      current: () => boolean,
      prepare?: () => Promise<AutomationDraft | null>
    ) =>
      submitAutomationCreate(
        {
          attempt,
          latestDraft,
          rows,
          isCurrentSnapshot,
          formKey,
          triggerReconcile: () => {
            dismissedConflictKey.current = null
            setReconcileTrigger((value) => value + 1)
          }
        },
        {
          client,
          draft,
          untouched,
          targets,
          capabilities,
          current,
          prepare
        }
      )
  }
}
