import * as cuts from './structured-agent-session-usage-limit-disposition'
import * as send from './structured-agent-session-usage-limit-send'
import {
  switchFreeIdentity,
  type HostUsageLimitCut
} from './structured-agent-session-usage-limit-chain'
import { usageLimitCutLaunch } from './structured-agent-session-usage-limit-relaunch'

type Send = Parameters<typeof send.sendUsageLimitContinue>[0]
type SendCut = send.UsageLimitContinueSendCut
type Context = Pick<Send, 'deps' | 'holds' | 'attempts' | 'cold'> & {
  activeCut: (id: string, cut: HostUsageLimitCut | null) => HostUsageLimitCut | null
  available: (id: string) => boolean
  tick: () => Promise<void>
}
type Selection = {
  provider: string
  switchedAt: number
  current: () => boolean
  cutIds?: ReadonlySet<string>
  usable: (source: string | null, model?: string) => boolean
}

/** Chats a person points at the selected account to continue by hand, outside the automatic setting. */
export class SelectedAccountChats {
  private readonly pending = new Map<string, Selection>()

  constructor(private readonly context: Context) {}

  private open(provider: string) {
    const { store } = this.context.deps.host
    return cuts
      .openUsageLimitChats(store)
      .filter((id) => store.getRecord(id)?.provider === provider)
  }

  retain(shown: ReadonlySet<string>) {
    for (const [id, selection] of this.pending) {
      if (!shown.has(id) || !selection.current()) {
        this.pending.delete(id)
      }
    }
  }

  async enqueue(selection: Selection) {
    const ids =
      selection.cutIds && new Set(Array.from(selection.cutIds, (cut) => cut.split(':', 1)[0]))
    for (const id of this.open(selection.provider)) {
      if (!ids || ids.has(id)) {
        this.pending.set(id, selection)
      }
    }
    await this.context.tick()
  }

  private row(id: string, read: HostUsageLimitCut, provider: string, switchedAt: number) {
    const { deps, holds, attempts, available } = this.context
    const { host, now } = deps
    const record = host.store.getRecord(id)
    const attempt = attempts.get(id)
    if (
      !record ||
      record.provider !== provider ||
      !read.turnEndedAt ||
      read.turnEndedAt > switchedAt ||
      (attempt && attempt.count >= 5 && attempt.identity === switchFreeIdentity(read)) ||
      !available(id)
    ) {
      return
    }
    const launch = usageLimitCutLaunch(record.launchedAccount, read.fence)
    const cut = holds.withSwitchReset(id, read)
    const eligible =
      record.location.wslDistro === null &&
      record.providerHandleChain.length > 0 &&
      !launch.relaunched &&
      !attempt?.unconfirmed &&
      cuts.usageLimitCutContinuable(host, id, cut, true) &&
      holds.movedAndDue(id, cut, now())
    return {
      id,
      source: launch.accountId ?? null,
      workspaceId: record.location.workspaceId,
      title: record.conversationName,
      model: record.options?.model,
      cutId: `${id}:${switchFreeIdentity(read)}`,
      eligible
    }
  }

  async list(provider: string, switchedAt: number, current: () => boolean) {
    const { deps, cold, activeCut, holds } = this.context
    const open = this.open(provider)
    await cold.readUnread(open)
    holds.beginPass(deps.now())
    const chats: NonNullable<ReturnType<SelectedAccountChats['row']>>[] = []
    for (const id of open) {
      if (!current()) {
        break
      }
      if (!deps.sessions.has(id) && !cold.has(id)) {
        continue
      }
      const raw = await cold.readForSweep(id)
      const read = raw !== 'unreadable' && activeCut(id, raw)
      if (!read || !current()) {
        continue
      }
      await holds.attribute(id, deps.host, read, deps.now())
      const row = this.row(id, read, provider, switchedAt)
      if (row) {
        chats.push(row)
      }
    }
    return chats
  }

  take(id: string, cut: HostUsageLimitCut | null) {
    const selection = this.pending.get(id)
    if (!selection) {
      return
    }
    const { provider, switchedAt, current, cutIds, usable } = selection
    const finish = () => {
      if (this.pending.get(id) === selection) {
        this.pending.delete(id)
      }
    }
    const eligible: Send['eligible'] = (key, read): read is SendCut => {
      const row = current() && this.row(key, read, provider, switchedAt)
      if (row && cutIds && !cutIds.has(row.cutId)) {
        finish()
        return false
      }
      return !!row && row.eligible && read.resetsAt !== undefined && usable(row.source, row.model)
    }
    if (!cut || !eligible(id, cut)) {
      if (!cut || !current() || (this.context.attempts.get(id)?.count ?? 0) >= 5) {
        finish()
      }
      return
    }
    return {
      id,
      cut,
      at: this.context.attempts.get(id)?.at ?? 0,
      send: () =>
        send.sendUsageLimitContinue({
          ...this.context,
          id,
          cut,
          eligible,
          selected: () => this.pending.get(id) === selection && eligible(id, cut)
        })
    }
  }
}
