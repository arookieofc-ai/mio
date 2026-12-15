/** In a working chat, a mailbox's later mail waits behind its one waiting card and then goes folded,
 *  once the chat takes that card in. An escalation goes past the wait at once, as its own card. */

import { selectOwnedMail } from '../../structured-mail-owner-narrowing'
import type { MessageRow } from '../../db/orchestration-records'
import { BOT_ITEM_MAIL_SENDER } from '../../../../../shared/bots/bot-item-mail-sender'
import { parseBotItemMailOwner } from '../../../../../shared/bots/bot-item-owner'
import { botItemMailImageBlocks } from '../structured-mail/bot-item-mail-images'
import type {
  StructuredMailboxPointerHost,
  StructuredPointerTarget
} from './structured-mailbox-pointer-host-contract'
import type { StructuredMailboxParking } from '../structured-mail/structured-mailbox-parking'
import * as mailCustody from '../structured-mail/structured-mail-custody'
import type { StructuredMailAdmitResult as AdmitResult } from './structured-mail-card-admission'

type Selection = Parameters<typeof selectOwnedMail>[1]

/** Mail with images goes as its own card so its image attachments stay on that card. */
function solo(message: MessageRow): boolean {
  return botItemMailImageBlocks(message).length > 0
}

/** Item mail folds only with other non-image item mail of the same owning bot. */
function sameFoldGroup(a: MessageRow, b: MessageRow): boolean {
  const aItem = a.from_handle === BOT_ITEM_MAIL_SENDER
  const bItem = b.from_handle === BOT_ITEM_MAIL_SENDER
  if (aItem !== bItem) {
    return false
  }
  if (!aItem) {
    return true
  }
  return (
    (parseBotItemMailOwner(a.payload)?.botId ?? null) ===
    (parseBotItemMailOwner(b.payload)?.botId ?? null)
  )
}

/** A working chat holds this mailbox's later mail behind its one waiting card and folds it: a
 *  coordinator's or bot's inbox, never a coordinator's steering of its worker. */
export function foldsWhileWorking(mailboxHandle: string): boolean {
  return !mailboxHandle.startsWith('dispatch:')
}

export class StructuredMailWorkingHold {
  /** Per mailbox: the card with mail other than escalations that the chat's queue last took. */
  private readonly ordinaryCard = new Map<string, { sessionId: string; operationId: string }>()
  /** Mailboxes whose waiting card, from before this process, has been looked for once. */
  private readonly coldProbed = new Set<string>()

  constructor(
    private readonly host: () => StructuredMailboxPointerHost,
    private readonly parking: StructuredMailboxParking
  ) {}

  onQueued(
    mailboxHandle: string,
    sessionId: string,
    operationId: string,
    card: readonly { type: string }[]
  ): void {
    // A card of escalations alone holds nothing: escalations go past the wait.
    if (foldsWhileWorking(mailboxHandle) && card.some(({ type }) => type !== 'escalation')) {
      this.ordinaryCard.set(mailboxHandle, { sessionId, operationId })
    }
  }

  forget(mailboxHandle: string): void {
    this.ordinaryCard.delete(mailboxHandle)
    this.coldProbed.delete(mailboxHandle)
  }

  /** Before the parking forgets the session, while it still names the session's mailboxes. */
  forgetSession(sessionId: string): void {
    for (const [mailboxHandle] of this.parking.parkedFor(sessionId)) {
      this.coldProbed.delete(mailboxHandle)
      if (this.ordinaryCard.get(mailboxHandle)?.sessionId === sessionId) {
        this.ordinaryCard.delete(mailboxHandle)
      }
    }
  }

  /** Held: later mail waits, and any escalation has gone. Otherwise `idle` if it was read. */
  async check(input: {
    selection: Selection
    selectionDeps: Parameters<typeof selectOwnedMail>[0]
    offered: Set<string>
    outstanding: ReadonlySet<string> | undefined
    admitEscalation: (message: MessageRow) => Promise<'next' | 'park'>
  }): Promise<{ held: boolean; idle?: boolean }> {
    const { selection, selectionDeps, offered, outstanding, admitEscalation } = input
    await this.seed(selection, outstanding)
    const { mailboxHandle, sessionId } = selection
    const card = this.ordinaryCard.get(mailboxHandle)
    if (!card) {
      return { held: false }
    }
    const host = this.host()
    const idle =
      card.sessionId === sessionId && host.idle
        ? await host.idle(sessionId).catch(() => undefined)
        : undefined
    if (idle === false && (await host.waitingCard?.(sessionId, card.operationId))) {
      for (const message of selectOwnedMail(selectionDeps, {
        ...selection,
        types: ['escalation']
      })) {
        offered.add(`${message.id}:${sessionId}`)
        if ((await admitEscalation(message)) === 'park') {
          break
        }
      }
      return { held: true, idle }
    }
    // An idle chat takes its waiting card next; one that reads idle while paused must not strand mail.
    if (idle !== true) {
      this.ordinaryCard.delete(mailboxHandle)
    }
    return { held: false, idle }
  }

  /** The chat's state for a batch, read once: `check`'s read, or none for a lone message or a
   *  mailbox that never folds while working, where it cannot change the card. */
  async idleNow(
    mailboxHandle: string,
    sessionId: string,
    size: number,
    idle: boolean | undefined
  ): Promise<boolean | undefined> {
    if (idle !== undefined) {
      return idle
    }
    if (size <= 1 || !foldsWhileWorking(mailboxHandle)) {
      return undefined
    }
    const host = this.host()
    return host.idle ? host.idle(sessionId).catch(() => false) : undefined
  }

  /** Once per mailbox after a restart: find its ordinary card still waiting in the chat. */
  private async seed(selection: Selection, outstanding: ReadonlySet<string> | undefined) {
    const { db, mailboxHandle, sessionId, reservedTypes } = selection
    if (
      !foldsWhileWorking(mailboxHandle) ||
      this.coldProbed.has(mailboxHandle) ||
      this.ordinaryCard.has(mailboxHandle)
    ) {
      return
    }
    this.coldProbed.add(mailboxHandle)
    // Settled just now with nothing left in the chat: no card waits from before.
    if (outstanding?.size === 0 || !mailCustody.hasStructuredMailSends(db, mailboxHandle)) {
      return
    }
    // Watched first, so a handover during the probe still redrives the mailbox.
    this.parking.park(mailboxHandle, sessionId, reservedTypes)
    const ordinary = new Set<string>()
    for (const row of db.getStructuredMailSends(mailboxHandle)) {
      if (
        row.session_id === sessionId &&
        db.getMessageById(row.message_id)?.type !== 'escalation'
      ) {
        ordinary.add(row.operation_id)
      }
    }
    for (const operationId of ordinary) {
      if (await this.host().waitingCard?.(sessionId, operationId)) {
        this.ordinaryCard.set(mailboxHandle, { sessionId, operationId })
        return
      }
    }
  }
}

/** A pass's selected mail, oldest first, as cards: into a working chat each card folds what
 *  follows it (stopping before an escalation, which goes as its own card); into an idle chat only
 *  the first card folds. A card the chat's queue took ends the batch (`holds`): the rest stays
 *  unread until that card is handed over. */
export async function admitStructuredMailBatch(input: {
  mailboxHandle: string
  batch: readonly MessageRow[]
  idle: boolean | undefined
  selectedFor: string
  offered: ReadonlySet<string>
  resolveTarget: () => StructuredPointerTarget | null
  park: (sessionId: string) => void
  admitMessages: (
    target: StructuredPointerTarget,
    messages: readonly MessageRow[],
    fitPrefix: boolean
  ) => Promise<AdmitResult>
}): Promise<'park' | 'holds' | 'next'> {
  const { mailboxHandle, batch, idle, selectedFor, offered, resolveTarget, park, admitMessages } =
    input
  let first = true
  for (let at = 0; at < batch.length;) {
    // A takeover or release mid-batch skips the rest: the next pass selects it under the new owner.
    const target = resolveTarget()
    if (target?.sessionId !== selectedFor) {
      break
    }
    const head = batch[at]!
    if (offered.has(`${head.id}:${selectedFor}`)) {
      at++
      continue
    }
    // Parked first, so a send that throws is retried on this session's next journal edge.
    park(target.sessionId)
    const fold =
      foldsWhileWorking(mailboxHandle) &&
      !solo(head) &&
      head.type !== 'escalation' &&
      at + 1 < batch.length &&
      (idle === false || (first && idle === true))
    let result: AdmitResult
    if (fold) {
      let end = at + 1
      while (
        end < batch.length &&
        !solo(batch[end]!) &&
        sameFoldGroup(batch[end]!, head) &&
        batch[end]!.type !== 'escalation'
      ) {
        end++
      }
      const card = batch.slice(at, end)
      result = await admitMessages(target, card, idle === false)
      if (result.step === 'split') {
        // They go one by one: each is its own card, and a queued one ends the batch.
        for (const message of card) {
          if (resolveTarget()?.sessionId !== selectedFor) {
            break
          }
          result = await admitMessages(target, [message], false)
          at++
          if (result.step === 'park' || result.holdsOthers) {
            break
          }
        }
      } else {
        at += result.fitted
      }
    } else {
      result = await admitMessages(target, [head], false)
      at += result.fitted || 1
    }
    first = false
    if (result.step === 'park') {
      return 'park'
    }
    if (result.holdsOthers) {
      return 'holds'
    }
  }
  return 'next'
}
