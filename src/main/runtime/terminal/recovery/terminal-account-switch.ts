export type TerminalProvider = 'codex' | 'claude' | 'antigravity'
export type TerminalAccount = string | null

export type TerminalAccountRoster = {
  selected: TerminalAccount
  /** Only verified host logins, in the order shown in Accounts. */
  accounts: { id: TerminalAccount; identity: string; unavailable: boolean }[]
}

export type TerminalAccountDeps = {
  now: () => number
  selected: (provider: TerminalProvider) => TerminalAccount | undefined
  roster: (provider: TerminalProvider) => Promise<TerminalAccountRoster | null>
  select: (provider: TerminalProvider, target: string, current: () => boolean) => Promise<void>
}

type Selection = {
  from: TerminalAccount
  current: Set<() => boolean>
  result: Promise<string | undefined>
}

const UNKNOWN_RESET_MS = 60 * 60_000

/** Only the host selection is shared. Every pane must independently prove its own failed turn. */
export class TerminalAccountSwitch {
  private readonly pending = new Map<TerminalProvider, Selection>()
  private readonly spent = new Map<string, number>()

  constructor(private readonly deps: TerminalAccountDeps) {}

  private key(provider: TerminalProvider, id: TerminalAccount): string {
    return JSON.stringify([provider, id])
  }

  available(provider: TerminalProvider, id: string): boolean {
    return (this.spent.get(this.key(provider, id)) ?? 0) <= this.deps.now()
  }

  async resolve(
    provider: TerminalProvider,
    from: TerminalAccount,
    resetsAt: number | undefined,
    current: () => boolean
  ): Promise<string | undefined> {
    const now = this.deps.now()
    if (!current() || (resetsAt !== undefined && resetsAt <= now)) {
      return undefined
    }
    for (const [key, until] of this.spent) {
      if (until <= now) {
        this.spent.delete(key)
      }
    }
    const key = this.key(provider, from)
    this.spent.set(key, Math.max(this.spent.get(key) ?? 0, resetsAt ?? now + UNKNOWN_RESET_MS))

    const pending = this.pending.get(provider)
    if (pending) {
      if (pending.from === from) {
        pending.current.add(current)
        return pending.result
      }
      await pending.result
      if (!current()) {
        return undefined
      }
      return this.resolve(provider, from, resetsAt, current)
    }

    const interested = new Set([current])
    const result = this.choose(provider, from, () => [...interested].some((check) => check()))
    this.pending.set(provider, { from, current: interested, result })
    try {
      return await result
    } finally {
      this.pending.delete(provider)
    }
  }

  private async choose(
    provider: TerminalProvider,
    from: TerminalAccount,
    current: () => boolean
  ): Promise<string | undefined> {
    const initial = this.deps.selected(provider)
    const roster = await this.deps.roster(provider)
    if (!roster || initial !== roster.selected || !current()) {
      return undefined
    }
    const source = roster.accounts.findIndex((account) => account.id === from)
    if (source === -1) {
      return undefined
    }
    const ordered = roster.accounts.slice(source + 1).concat(roster.accounts.slice(0, source))
    const next = ordered.find(
      (candidate) =>
        candidate.id &&
        (initial === from || initial === candidate.id) &&
        candidate.identity !== roster.accounts[source].identity &&
        !candidate.unavailable &&
        this.available(provider, candidate.id)
    )
    const target = next?.id
    if (!target) {
      return undefined
    }
    // A pane left behind by a previous switch can join the current login without changing it.
    const canSelect = () =>
      this.deps.selected(provider) === initial && this.available(provider, target) && current()
    if (!canSelect()) {
      return undefined
    }
    if (initial === from) {
      await this.deps.select(provider, target, canSelect)
    }
    return this.deps.selected(provider) === target && this.available(provider, target)
      ? target
      : undefined
  }
}
