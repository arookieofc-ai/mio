import * as z from 'zod'
import {
  durableDraftRow,
  durableDraftRowKey,
  pageDraftRowBackend,
  type DurableDraftRow
} from '../drafts/durable-draft-rows'
import type { AutomationDraft } from './automation-draft'

// Only the fields the user changed are kept, so a field edited elsewhere since then is not reverted.
export type AutomationDraftEdits = Partial<AutomationDraft>

const draftSchema = z.object({
  targetEdited: z.boolean(),
  setupDecisionEdited: z.boolean(),
  name: z.string(),
  prompt: z.string(),
  agentId: z.string().nullable(),
  surface: z.string(),
  setupId: z.string(),
  workspaceId: z.string(),
  workspaceMode: z.enum(['existing', 'new_per_run']),
  rrule: z.string(),
  timezone: z.string(),
  baseBranch: z.string(),
  setupDecision: z.enum(['inherit', 'run', 'skip']),
  setupTrustHash: z.string(),
  reuseSession: z.boolean(),
  extraAgentArgs: z.string(),
  precheckCommand: z.string(),
  precheckTimeout: z.string(),
  grace: z.string()
} satisfies Record<keyof AutomationDraft, z.ZodType>)

const editsSchema = draftSchema.partial()
const formSchema = draftSchema.partial({
  targetEdited: true,
  setupDecisionEdited: true,
  surface: true,
  setupTrustHash: true
})
const sentSchema = z.object({
  sent: z.object({
    creationKey: z.string(),
    form: formSchema,
    firstForm: formSchema.optional(),
    priorForms: z.array(formSchema).optional(),
    untouched: formSchema
  })
})

/** A new automation as sent under its key; `firstForm`/`priorForms` preserve earlier sends (absent in older records), and `untouched` is the form its saved edits are laid over. */
type SentAutomation = {
  creationKey: string
  form: AutomationDraft
  firstForm?: AutomationDraft
  priorForms?: AutomationDraft[]
  untouched: AutomationDraft
}

const MAX_PRIOR_SENT_FORMS = 8

function canonicalFormJson(form: AutomationDraft): string {
  return JSON.stringify(
    Object.fromEntries(Object.entries(form).sort(([a], [b]) => a.localeCompare(b)))
  )
}

function collectPriorForms(previous: SentAutomation, nextForm: AutomationDraft): AutomationDraft[] {
  const candidates = [
    previous.firstForm ?? previous.form,
    ...(previous.priorForms ?? []),
    previous.form
  ]
  const nextJson = canonicalFormJson(nextForm)
  const seen = new Set<string>([nextJson])
  const unique: AutomationDraft[] = []
  for (const form of candidates) {
    const json = canonicalFormJson(form)
    if (!seen.has(json)) {
      seen.add(json)
      unique.push(form)
    }
  }
  if (unique.length <= MAX_PRIOR_SENT_FORMS) {
    return unique
  }
  return [unique[0]!, ...unique.slice(-(MAX_PRIOR_SENT_FORMS - 1))]
}

type Slot = {
  edits: AutomationDraftEdits | null
  // Sent with its answer still missing: saved with the form it belongs to.
  sent: SentAutomation | undefined
  // A drop before the row was read: the stored copy is what was dropped, so it never comes back.
  dropped: boolean
  // Dropped since the editor opened: that editor's later typing is not saved (its automation may exist now).
  closed: boolean
  // The open editor, told whenever a read (the first or a retried one) brings saved edits.
  onRestore: ((edits: AutomationDraftEdits) => void) | null
  row: DurableDraftRow
}
const slots = new Map<string, Slot>()

/** One row per authority (the paired host, or a server) and automation, `new` for a create. */
export function automationEditorDraftKey(executionHost?: string, automationId?: string): string {
  return durableDraftRowKey(
    'automation',
    '',
    `${executionHost ?? 'paired'}:${automationId ?? 'new'}`
  )
}

/** Lays saved edits over the form, except on fields the user has changed since it opened. */
export function laySavedEdits(
  form: AutomationDraft,
  original: AutomationDraft,
  edits: AutomationDraftEdits
): AutomationDraft {
  const before = new Map(Object.entries(original))
  const now = new Map(Object.entries(form))
  const untouched = Object.entries(edits).filter(([key]) => now.get(key) === before.get(key))
  return untouched.length ? { ...form, ...Object.fromEntries(untouched) } : form
}

function slotFor(key: string): Slot {
  let slot = slots.get(key)
  if (!slot) {
    const created: Slot = {
      edits: null,
      sent: undefined,
      dropped: false,
      closed: false,
      onRestore: null,
      row: durableDraftRow(key, {
        backend: () => pageDraftRowBackend(key),
        snapshot: () => {
          if (!created.edits && !created.sent) {
            return null
          }
          return {
            ...created.edits,
            ...(created.sent ? { sent: created.sent } : {})
          }
        },
        restore: (saved) => {
          if (created.dropped) {
            return
          }
          const parsedSent = sentSchema.safeParse(saved)
          if (parsedSent.success && !created.sent) {
            created.sent = parsedSent.data.sent
          }
          const parsed = editsSchema.safeParse(saved)
          if (!parsed.success || Object.keys(parsed.data).length === 0) {
            return
          }
          // Fields typed before the read landed win over the saved copy.
          created.edits = { ...parsed.data, ...created.edits }
          created.onRestore?.(created.edits)
        }
      })
    }
    slot = created
    slots.set(key, slot)
  }
  return slot
}

/** The page's copy: what was read, plus typing kept in memory while the store can't be read. */
export function readAutomationEditorDraft(key: string): AutomationDraftEdits | null {
  return slotFor(key).edits
}

export function readSentAutomation(key: string): SentAutomation | undefined {
  return slotFor(key).sent
}

export function isAutomationEditorDraftClosed(key: string): boolean {
  return slotFor(key).closed
}

/** Opens the row for an editor: reads it if it hasn't been, and hands saved edits to `onRestore`. */
export function watchAutomationEditorDraft(
  key: string,
  onRestore: (edits: AutomationDraftEdits) => void
): () => void {
  const slot = slotFor(key)
  slot.closed = false
  slot.onRestore = onRestore
  void slot.row.load()
  return () => {
    if (slot.onRestore === onRestore) {
      slot.onRestore = null
    }
  }
}

export function saveAutomationEditorDraft(key: string, edits: AutomationDraftEdits | null): void {
  const slot = slotFor(key)
  if (slot.closed) {
    return
  }
  slot.edits = edits
  slot.row.save(edits ? 'deferred' : 'immediate')
}

/** Saved before the new automation goes out, so the same form can't make a second one after a restart. */
export async function keepSentAutomation(key: string, sent: SentAutomation): Promise<void> {
  const slot = slotFor(key)
  // Sent again under the same key, earlier sent forms stay: the computer may have made any of them,
  // while `form` tracks the latest retry so reverting to an earlier form still counts as an edit.
  slot.sent =
    slot.sent?.creationKey === sent.creationKey
      ? {
          ...sent,
          firstForm: slot.sent.firstForm ?? slot.sent.form,
          priorForms: collectPriorForms(slot.sent, sent.form)
        }
      : sent
  slot.row.save('immediate')
  await slot.row.load()
}

export function loadAutomationEditorDraft(key: string): Promise<void> {
  return slotFor(key).row.load()
}

/** Loads the row's edits, or `undefined` when device storage could not be read. */
export async function loadAutomationEditorDraftEdits(
  key: string
): Promise<AutomationDraftEdits | null | undefined> {
  const slot = slotFor(key)
  await slot.row.load()
  return slot.row.state() === 'loaded' ? slot.edits : undefined
}

export async function loadSentAutomation(key: string): Promise<SentAutomation | undefined> {
  await loadAutomationEditorDraft(key)
  return readSentAutomation(key)
}

// Discarded edits, and edits the host now holds, must not come back.
export function discardAutomationEditorDraft(key: string): void {
  const slot = slotFor(key)
  slot.dropped ||= slot.row.state() === 'pending'
  slot.sent = undefined
  saveAutomationEditorDraft(key, null)
  slot.closed = true
}

export function dropAutomationEditorDraft(executionHost?: string, automationId?: string): void {
  discardAutomationEditorDraft(automationEditorDraftKey(executionHost, automationId))
}
