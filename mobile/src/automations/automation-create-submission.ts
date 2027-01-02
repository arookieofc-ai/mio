import type { RefObject } from 'react'
import { AUTOMATION_CREATE_IDEMPOTENCY_RUNTIME_CAPABILITY } from '../../../src/shared/automations/automation-runtime-capabilities'
import { randomV4Uuid } from '../platform/random-v4-uuid'
import { isRpcDeliveryUnknown } from '../transport/rpc/rpc-delivery-ambiguity'
import type { RpcResponse } from '../transport/rpc/rpc-wire-types'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import type { MobileAutomationRow } from './automation-reply-schema'
import { automationCreateWrite } from './automation-operations'
import { AUTOMATION_OUTCOME_UNKNOWN } from './automation-error'
import {
  automationCreateParams,
  automationDraftChanged,
  newAutomationDraft,
  type AutomationDraft
} from './automation-draft'
import type { AutomationTargets } from './automation-target-inventory'
import {
  discardAutomationEditorDraft,
  isAutomationEditorDraftClosed,
  keepSentAutomation,
  loadSentAutomation,
  readAutomationEditorDraft,
  readSentAutomation
} from './automation-editor-draft-row'
import { editsSinceSent } from './automation-create-reconcile'

const DEFINITIVE_CREATE_REFUSAL_CODES = new Set([
  'forbidden',
  'method_not_found',
  'method_not_supported',
  'invalid_argument',
  'automation_destination_invalid',
  'selector_not_found',
  'selector_ambiguous'
])

function isRefusedCreateResponse(response: RpcResponse, hasCreationKey: boolean): boolean {
  return (
    !response.ok &&
    // Without a key, only a refusal that can't come after the save is safe to send again.
    (hasCreationKey || DEFINITIVE_CREATE_REFUSAL_CODES.has(response.error.code))
  )
}

export type SubmittedAutomationCreate = {
  params: ReturnType<typeof automationCreateParams>
  draft: AutomationDraft
  affirmed?: boolean
  /** Resumed from a saved send: the computer may hold an earlier send's fields, not this form's. */
  resumed?: boolean
  /** Refused by the computer: keep its key for the next retry, in case an earlier send already made it. */
  refused?: boolean
  /** The form of the first send under this key. */
  firstDraft: AutomationDraft
  /** Earlier sent forms under this key (first + intermediate retries). */
  priorDrafts: AutomationDraft[]
  replyId?: string
}

export type PendingCreate = {
  submitted: SubmittedAutomationCreate | null
  creationKey: string
  saved: MobileAutomationRow
  baseline: AutomationDraft
  changes: Partial<AutomationDraft>
  changed: boolean
}

export function resolvePendingCreate(
  rows: readonly MobileAutomationRow[],
  creating: boolean,
  isCurrentSnapshot: () => boolean,
  formKey: string,
  submitted: SubmittedAutomationCreate | null,
  latestDraft: AutomationDraft | null
): PendingCreate | null {
  const sent = submitted ? undefined : readSentAutomation(formKey)
  const sentDraft = submitted?.draft ?? sent?.form
  if (!sentDraft || (submitted && !creating) || !isCurrentSnapshot()) {
    return null
  }
  const creationKey = (submitted?.params ?? sent)?.creationKey
  const saved = rows.find((entry) =>
    creationKey
      ? entry.automation.creationKey === creationKey
      : entry.automation.id === submitted?.replyId
  )
  if (!saved) {
    return null
  }
  const baseline = newAutomationDraft(saved.automation)
  // The saved edits, not the form on screen, which may not show them yet.
  const current = sent
    ? { ...sent.untouched, ...readAutomationEditorDraft(formKey) }
    : (latestDraft ?? sentDraft)
  const priors = submitted
    ? submitted.priorDrafts
    : [
        ...(sent?.firstForm ? [sent.firstForm] : []),
        ...(sent?.priorForms ?? []),
        ...(sent && !sent.firstForm && !sent.priorForms?.length ? [sent.form] : [])
      ]
  const changes = editsSinceSent(current, sentDraft, priors, baseline)
  return {
    submitted,
    creationKey: creationKey ?? saved.automation.id,
    saved,
    baseline,
    changes,
    changed: Object.keys(changes).length > 0
  }
}

function buildSubmittedCreate(options: {
  refused: SubmittedAutomationCreate | null
  kept: Awaited<ReturnType<typeof loadSentAutomation>>
  prepared: AutomationDraft
  draft: AutomationDraft
  targets: AutomationTargets
  capabilities: readonly string[]
  existingKey: string | undefined
}): SubmittedAutomationCreate {
  const { refused, kept, prepared, draft, targets, capabilities, existingKey } = options
  const priorDrafts = refused
    ? [...refused.priorDrafts, refused.draft]
    : kept
      ? [...(kept.firstForm ? [kept.firstForm] : []), ...(kept.priorForms ?? []), kept.form]
      : [{ ...draft }]
  return {
    params: automationCreateParams(
      prepared,
      targets,
      // The key of this form's last send: had that been made after all, this can't make a second.
      existingKey ??
        (capabilities.includes(AUTOMATION_CREATE_IDEMPOTENCY_RUNTIME_CAPABILITY)
          ? randomV4Uuid()
          : undefined)
    ),
    draft: { ...draft },
    resumed: refused?.resumed ?? kept !== undefined,
    firstDraft: refused?.firstDraft ?? kept?.firstForm ?? kept?.form ?? { ...draft },
    priorDrafts
  }
}

export async function submitAutomationCreate(
  state: {
    attempt: RefObject<SubmittedAutomationCreate | null>
    latestDraft: RefObject<AutomationDraft | null>
    rows: readonly MobileAutomationRow[]
    isCurrentSnapshot: () => boolean
    formKey: string
    triggerReconcile: () => void
  },
  request: {
    client: RpcClient
    draft: AutomationDraft
    untouched: AutomationDraft
    targets: AutomationTargets
    capabilities: readonly string[]
    current: () => boolean
    prepare?: () => Promise<AutomationDraft | null>
  }
): Promise<void> {
  const { attempt, latestDraft, rows, isCurrentSnapshot, formKey, triggerReconcile } = state
  const { client, draft, untouched, targets, capabilities, current, prepare } = request
  if (attempt.current?.affirmed) {
    triggerReconcile()
    return
  }
  if (attempt.current && !attempt.current.params.creationKey) {
    throw new Error(AUTOMATION_OUTCOME_UNKNOWN)
  }
  const refused = attempt.current?.refused ? attempt.current : null
  const firstSubmission = attempt.current === refused
  const generation = client.getGeneration?.()
  const sameAuthority = () => current() && generation === client.getGeneration?.()
  // The list can settle the form while its saved copy is read or written.
  const stillUnsent = () => sameAuthority() && !isAutomationEditorDraftClosed(formKey)
  const prepared = firstSubmission && prepare ? await prepare() : draft
  const kept = attempt.current ? undefined : await loadSentAutomation(formKey)
  if (!prepared || !stillUnsent()) {
    return
  }
  const existingKey = attempt.current?.params.creationKey ?? kept?.creationKey
  if (
    existingKey &&
    isCurrentSnapshot() &&
    rows.some((entry) => entry.automation.creationKey === existingKey)
  ) {
    triggerReconcile()
    return
  }
  const submitted: SubmittedAutomationCreate =
    (refused ? null : attempt.current) ??
    buildSubmittedCreate({ refused, kept, prepared, draft, targets, capabilities, existingKey })
  if (submitted.params.creationKey) {
    await keepSentAutomation(formKey, {
      creationKey: submitted.params.creationKey,
      form: submitted.draft,
      firstForm: submitted.firstDraft,
      priorForms: submitted.priorDrafts,
      untouched: { ...untouched }
    })
    if (!stillUnsent()) {
      return
    }
  }
  attempt.current = submitted
  const notMade = () => {
    if (submitted.params.creationKey) {
      submitted.refused = true
    } else {
      attempt.current = null
    }
  }
  const sameAttempt = () => attempt.current === submitted && sameAuthority()
  let response: RpcResponse
  try {
    response = await automationCreateWrite.request(client, submitted.params, {
      failWhenDisconnected: true
    })
  } catch (failure) {
    if (submitted.affirmed && sameAuthority()) {
      return
    }
    if (firstSubmission && !isRpcDeliveryUnknown(failure) && sameAttempt()) {
      notMade()
      throw failure
    }
    throw new Error(AUTOMATION_OUTCOME_UNKNOWN)
  }
  if (!sameAuthority()) {
    throw new Error(AUTOMATION_OUTCOME_UNKNOWN)
  }
  if (submitted.affirmed) {
    return
  }
  if (isRefusedCreateResponse(response, Boolean(submitted.params.creationKey))) {
    notMade()
    automationCreateWrite.interpret(response)
  }
  try {
    submitted.replyId = automationCreateWrite.interpret(response).automation.id
  } catch {
    throw new Error(AUTOMATION_OUTCOME_UNKNOWN)
  }
  submitted.affirmed = true
  // A resumed or edited-since-send form may hold edits the computer's answer lacks; the list settles it.
  if (
    !submitted.resumed &&
    (!latestDraft.current || !automationDraftChanged(submitted.draft, latestDraft.current))
  ) {
    discardAutomationEditorDraft(formKey)
  }
}
