// State, durable text recovery, save lifecycle, and leave/Back protection for BotAutomationEditor.
import { useEffect, useRef, useState } from 'react'
import type { AutomationOwnerPrecondition } from '../../../src/shared/automations/ownership/automation-owner-precondition'
import { missingBotResultsPlace } from '../../../src/shared/automations/bot-automation-target-edit'
import type { BotAgent } from '../../../src/shared/bot-types'
import { translate } from '../i18n/mobile-i18n'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useBackClaim } from '../navigation/use-back-claim'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { readBotAgentChoices } from '../bots/new-bot-host-reads'
import { automationErrorMessage } from './automation-error'
import { automationShowRead, automationUpdateWrite } from './automation-operations'
import type { MobileAutomation } from './automation-reply-schema'
import { useAutomationLeaveGuard, type AutomationLeaveSlot } from './AutomationEditorNavigation'
import type { PresentAutomationSheet } from './AutomationSheets'
import {
  botAutomationChanged,
  botAutomationDraft,
  botAutomationUpdates,
  type BotAutomationDraft
} from './bot-automation-edit-draft'
import {
  botAutomationTextKey,
  forgetBotAutomationText,
  keepBotAutomationText,
  keptBotAutomationText,
  loadBotAutomationText,
  runningBotAutomationSave,
  startBotAutomationSave
} from './bot-automation-kept-text'

type BotAutomationEditorSessionOptions = {
  client: RpcClient | null
  hostKey: string
  automationId: string
  expectedOwner?: AutomationOwnerPrecondition
  onBack: () => void
  onSaved: (automation: MobileAutomation) => void
  present: PresentAutomationSheet
  leaveGuard?: AutomationLeaveSlot
  sheet?: { onChanged: (changed: boolean) => void }
}

export function useBotAutomationEditor(options: BotAutomationEditorSessionOptions) {
  const t = useMobileTranslation()
  const [saved, setSaved] = useState<MobileAutomation | null>(null)
  const [draft, setDraft] = useState<BotAutomationDraft | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [settled, setSettled] = useState(false)
  const [agents, setAgents] = useState<BotAgent[] | null>(null)
  const [reload, setReload] = useState(0)
  // False once it closes, sliding away included: a late save must not move the page, nor Back ask again.
  const open = useRef(true)
  const loadedKey = useRef<string | null>(null)
  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
    }
  }, [])
  const { client, hostKey, automationId, expectedOwner } = options
  const textKey = botAutomationTextKey(hostKey, automationId)

  useEffect(() => {
    if (!client) {
      return
    }
    const reading = new AbortController()
    void runningBotAutomationSave(textKey)
      .then(() =>
        Promise.all([
          automationShowRead.request(client, {
            id: automationId,
            ...(expectedOwner ? { expectedOwner } : {})
          }),
          loadBotAutomationText(textKey)
        ])
      )
      .then(([reply]) => {
        if (reading.signal.aborted) {
          return
        }
        const { automation } = automationShowRead.interpret(reply)
        // A new connection re-reads it; the edits and the record they are measured from both stay,
        // so a save sends only what was edited here.
        if (loadedKey.current !== textKey) {
          loadedKey.current = textKey
          const typed = keptBotAutomationText(textKey, automation)
          setSaved(automation)
          setDraft({ ...botAutomationDraft(automation), ...typed })
        }
        setError(null)
      })
      .catch((failure: unknown) => {
        if (!reading.signal.aborted) {
          setError(automationErrorMessage(failure, translate))
        }
      })
    void readBotAgentChoices(client, reading.signal).then(
      (choices) => {
        if (!reading.signal.aborted) {
          setAgents(choices)
        }
      },
      () => undefined
    )
    return () => reading.abort()
  }, [client, automationId, expectedOwner, textKey, reload])

  const changed = !settled && saved !== null && draft !== null && botAutomationChanged(saved, draft)
  const onChanged = options.sheet?.onChanged
  useEffect(() => {
    onChanged?.(changed || busy)
  }, [changed, busy, onChanged])

  const guard = useAutomationLeaveGuard(
    changed,
    options.leaveGuard,
    options.present,
    () => forgetBotAutomationText(textKey),
    busy
  )
  const leave = (then: () => void) => {
    // Stays until a save answers, so its failure is seen.
    if (!busy && open.current) {
      guard(then)
    }
  }
  const back = () =>
    leave(() => {
      open.current = false
      setSettled(true)
      options.onBack()
    })
  // Claimed once there is something to lose, so it is newer than its page's own Back; a sheet holds Back itself.
  useBackClaim(
    !options.sheet && (changed || busy)
      ? () => {
          back()
          return true
        }
      : null
  )

  const change = (patch: Partial<BotAutomationDraft>) => {
    setDraft((current) => (current ? { ...current, ...patch } : current))
    if (saved) {
      keepBotAutomationText(textKey, saved, patch)
    }
    setError(null)
  }

  const save = async () => {
    if (busy || !client || !saved || !draft) {
      return
    }
    if (!draft.prompt.trim()) {
      setError(t('automations.botTarget.promptMissing', 'Enter what it should do.'))
      return
    }
    const missing = draft.target ? missingBotResultsPlace(draft.target) : null
    if (missing) {
      setError(
        missing === 'channel'
          ? t('automations.botTarget.channelMissing', 'Enter the channel to send results to.')
          : t(
              'automations.botTarget.linearIssueInvalid',
              'Enter the Linear issue to send results to, like ENG-123.'
            )
      )
      return
    }
    const updates = botAutomationUpdates(saved, draft, Date.now())
    setBusy(true)
    const saveEnded = startBotAutomationSave(textKey)
    try {
      const { automation } = automationUpdateWrite.interpret(
        await automationUpdateWrite.request(
          client,
          {
            id: saved.id,
            updates,
            ...(expectedOwner ? { expectedOwner } : {})
          },
          { failWhenDisconnected: true }
        )
      )
      forgetBotAutomationText(textKey, updates)
      if (open.current) {
        open.current = false
        setSettled(true)
        options.onSaved(automation)
      }
    } catch (failure) {
      setError(automationErrorMessage(failure, translate))
    } finally {
      saveEnded()
      setBusy(false)
    }
  }

  return {
    saved,
    draft,
    error,
    busy,
    agents,
    changed,
    refresh: () => setReload((value) => value + 1),
    change,
    leave,
    back,
    save
  }
}
