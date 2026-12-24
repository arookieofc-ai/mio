import type { BotItemsOp } from './bot-items-ops'

// Each operation declares which pending mark reads it can invalidate.
type BotItemMarkReach = 'none' | 'uid' | 'add' | 'ownerStatus' | 'ownerSnooze'

const OP_MARK_REACH: Record<BotItemsOp, BotItemMarkReach> = {
  get: 'none',
  byNumber: 'none',
  links: 'none',
  events: 'none',
  eventsBefore: 'none',
  linksTo: 'none',
  itemsLinking: 'none',
  reportFact: 'none',
  linkedDispatchRefs: 'none',
  list: 'none',
  needsYou: 'none',
  markFacts: 'none',
  ownerStatusTargets: 'none',
  viewRows: 'none',
  showRows: 'none',
  closes: 'none',
  usageLimitWaitUids: 'none',
  ownerCommentByRequest: 'none',
  latestEventId: 'none',
  owedMail: 'none',
  owedCommentAttachmentUploads: 'none',
  markMailSent: 'none',
  set: 'uid',
  comment: 'uid',
  close: 'uid',
  link: 'uid',
  linkStartedWorker: 'uid',
  usageLimitWait: 'uid',
  mioComment: 'uid',
  ownerComment: 'uid',
  add: 'add',
  ownerStatus: 'ownerStatus',
  ownerSnooze: 'ownerSnooze'
}

/** Fixed, so the guard holds no entry per item or bot: two items sharing a slot only cost a prune a retry. */
const SLOTS = 1024

function botItemWriteSlot(uid: string): number {
  // FNV-1a.
  let hash = 0x811c9dc5
  for (let index = 0; index < uid.length; index += 1) {
    hash = Math.imul(hash ^ uid.charCodeAt(index), 0x01000193)
  }
  return (hash >>> 0) % SLOTS
}

function hasUid(entry: unknown): entry is { uid: string } {
  return (
    typeof entry === 'object' && entry !== null && 'uid' in entry && typeof entry.uid === 'string'
  )
}

/** The items a call names, or `all` when it names none it can be held to. */
function reachedUids(reach: BotItemMarkReach, args: readonly unknown[]): readonly string[] | 'all' {
  const [first] = args
  switch (reach) {
    case 'none':
      return []
    case 'uid':
      return typeof first === 'string' ? [first] : 'all'
    case 'add':
      // Without a uid the store makes a fresh one, which no device has seen to mark.
      return hasUid(first) ? [first.uid] : []
    case 'ownerStatus': {
      const uids =
        typeof first === 'object' && first !== null && 'uids' in first ? first.uids : null
      return Array.isArray(uids) && uids.every((uid) => typeof uid === 'string') ? uids : 'all'
    }
    case 'ownerSnooze': {
      const items =
        typeof first === 'object' && first !== null && 'items' in first ? first.items : null
      return Array.isArray(items) && items.every(hasUid) ? items.map((item) => item.uid) : 'all'
    }
  }
}

/** What an items read was sent against: the shared revision, and each named item's slot. */
export type BotItemsRevision = {
  readonly all: number
  readonly slots: readonly (readonly [number, number])[]
}

export class BotItemWriteRevisions {
  private readonly slots = new Float64Array(SLOTS)
  private all = 0

  // The worker processes calls in send order, so an in-flight write must invalidate pending reads.
  sent(op: BotItemsOp, args: readonly unknown[] = []): void {
    const uids = reachedUids(OP_MARK_REACH[op], args)
    if (uids === 'all') {
      this.all += 1
      return
    }
    for (const uid of uids) {
      this.slots[botItemWriteSlot(uid)] += 1
    }
  }

  /** The store closed: no read sent before stands, host-wide or per item. */
  closed(): void {
    this.all += 1
  }

  /** Taken before a read of `uids` is sent. */
  itemsRevision(uids: readonly string[]): BotItemsRevision {
    const slots = [...new Set(uids.map(botItemWriteSlot))]
    return { all: this.all, slots: slots.map((slot) => [slot, this.slots[slot]!] as const) }
  }

  /** True while nothing that could change the read's items was sent since `itemsRevision`. */
  itemsUnchanged(revision: BotItemsRevision): boolean {
    return (
      revision.all === this.all &&
      revision.slots.every(([slot, value]) => this.slots[slot] === value)
    )
  }
}
