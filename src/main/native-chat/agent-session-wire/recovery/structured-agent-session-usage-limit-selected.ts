import * as cuts from './structured-agent-session-usage-limit-disposition'
import * as send from './structured-agent-session-usage-limit-send'
import {
  switchFreeIdentity,
  type HostUsageLimitCut
} from './structured-agent-session-usage-limit-chain'
import { usageLimitCutLaunch } from './structured-agent-session-usage-limit-relaunch'

type Send = Parameters<typeof send.sendUsageLimitContinue>[0]
type Context = Pick<Send, 'deps' | 'holds' | 'attempts' | 'cold'> & {
  available: (id: string) => boolean
}
type Selection = {
  provider: string
  switchedAt: number
  manual: boolean
  current: () => boolean
  cutId: string
}
export type SelectedAccountChat = {
  id: string
  source: string | null
  workspaceId: string
  title?: string
  model?: string
  cutId: string
  eligible: boolean
}

/** Chats a person points at the selected account to continue by hand, outside the automatic setting. */
export class SelectedAccountChats {
  private readonly resuming = new Set<string>()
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

  private row(
    id: string,
    read: HostUsageLimitCut,
    provider: string,
    switchedAt: number,
    manual: boolean
  ) {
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
      cut.resetsAt !== undefined &&
      !attempt?.unconfirmed &&
      cuts.usageLimitCutContinuable(host, id, cut, true) &&
      (manual
        ? holds.manualMoveDue(id, read, switchedAt, provider, now())
        : holds.movedAndDue(id, read, now()))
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
    const { deps, cold, holds } = this.context
    const open = this.open(provider)
    await cold.readUnread(open)
    holds.beginPass(deps.now())
    const chats: SelectedAccountChat[] = []
    let checkedSelection = false
    for (const id of open) {
      if (!current()) {
        break
      }
      if (!deps.sessions.has(id) && !cold.has(id)) {
        continue
      }
      const raw = await cold.readForSweep(id)
      const read = raw !== 'unreadable' && raw
      if (!read || !current()) {
        continue
      }
      await holds.attribute(id, deps.host, read, deps.now())
      if (!checkedSelection && holds.isSwitchedMove(id, read)) {
        checkedSelection = true
        await holds.waitForMovedAccount(id)
        if (!current() || this.manualSwitchAt(provider) !== switchedAt) {
          break
        }
      }
      const manual = deps.host.usageLimitAutoContinue?.isEnabled() !== true
      const row = this.row(id, read, provider, switchedAt, manual)
      if (row) {
        chats.push(row)
      }
    }
    return chats
  }

  private manualSwitchAt(provider: string) {
    return this.context.deps.host.usageLimitAutoContinue?.manualSwitchAt?.(provider) ?? 0
  }

  private stale(id: string, selection: Selection) {
    return (
      !selection.current() ||
      selection.manual !== (this.context.deps.host.usageLimitAutoContinue?.isEnabled() !== true) ||
      this.manualSwitchAt(selection.provider) !== selection.switchedAt ||
      !this.open(selection.provider).includes(id) ||
      this.context.deps.host.store.getRecord(id)?.provider !== selection.provider
    )
  }

  async queue(
    input: {
      id: string
      provider: 'claude' | 'codex' | 'antigravity'
      switchedAt: number
      cutId: string
    },
    current: () => boolean,
    tick: () => Promise<void>
  ): Promise<'queued' | 'ineligible' | 'stale' | 'absent' | 'busy'> {
    if (this.resuming.has(input.id)) {
      return 'busy'
    }
    this.resuming.add(input.id)
    try {
      const outcome = await this.context.deps.serialize(input.id, () =>
        this.resume({ ...input, current })
      )
      if (outcome === 'queued') {
        // Sending may acquire this chat's lock again.
        await tick()
      }
      return outcome
    } finally {
      this.resuming.delete(input.id)
    }
  }

  private async resume(input: {
    id: string
    provider: string
    switchedAt: number
    cutId: string
    current: () => boolean
  }): Promise<'queued' | 'ineligible' | 'stale' | 'absent' | 'busy'> {
    if (this.pending.has(input.id)) {
      return 'busy'
    }
    if (
      !input.current() ||
      input.switchedAt <= 0 ||
      this.manualSwitchAt(input.provider) !== input.switchedAt
    ) {
      return 'stale'
    }
    const record = this.context.deps.host.store.getRecord(input.id)
    const cut = await this.context.cold.read(input.id, true)
    if (!record || !cut) {
      return 'absent'
    }
    if (
      record.provider !== input.provider ||
      cut.turnEndedAt === undefined ||
      cut.turnEndedAt > input.switchedAt
    ) {
      return 'stale'
    }
    if (!this.open(input.provider).includes(input.id) || !this.context.available(input.id)) {
      return 'stale'
    }
    this.context.holds.beginPass(this.context.deps.now())
    const read = cut
    await this.context.holds.attribute(
      input.id,
      this.context.deps.host,
      read,
      this.context.deps.now()
    )
    const manual = this.context.deps.host.usageLimitAutoContinue?.isEnabled() !== true
    const row = this.row(input.id, read, input.provider, input.switchedAt, manual)
    if (!row || row.cutId !== input.cutId) {
      return 'stale'
    }
    if (
      !input.current() ||
      this.pending.has(input.id) ||
      this.manualSwitchAt(input.provider) !== input.switchedAt
    ) {
      return this.pending.has(input.id) ? 'busy' : 'stale'
    }
    const selection: Selection = {
      provider: input.provider,
      switchedAt: input.switchedAt,
      manual,
      current: input.current,
      cutId: input.cutId
    }
    if (!row.eligible) {
      return 'ineligible'
    }
    this.pending.set(input.id, selection)
    return 'queued'
  }

  take(id: string, cut: HostUsageLimitCut | null) {
    const selection = this.pending.get(id)
    if (!selection) {
      return
    }
    const { holds, deps } = this.context
    const now = deps.now
    const { provider, switchedAt, cutId, manual } = selection
    const finish = () => {
      if (this.pending.get(id) === selection) {
        this.pending.delete(id)
      }
    }
    if (this.stale(id, selection)) {
      finish()
      return
    }
    const eligible: Send['eligible'] = (key, read): read is Send['cut'] => {
      if (this.stale(key, selection) || cutId !== `${key}:${switchFreeIdentity(read)}`) {
        finish()
        return false
      }
      const row = this.row(key, read, provider, switchedAt, manual)
      return row?.eligible === true && read.resetsAt !== undefined
    }
    if (!cut || (this.context.attempts.get(id)?.count ?? 0) >= 5) {
      finish()
      return
    }
    if (!eligible(id, cut)) {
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
          selected: () => this.pending.get(id) === selection && eligible(id, cut),
          ready: (key, current) =>
            manual
              ? holds.manualMoveDue(key, current, switchedAt, provider, now())
              : holds.movedAndDue(key, current, now()),
          onAccepted: finish,
          onTerminalFailure: (reason) => {
            if (reason === 'superseded' || reason === 'failed') {
              finish()
            }
          }
        })
    }
  }
}
