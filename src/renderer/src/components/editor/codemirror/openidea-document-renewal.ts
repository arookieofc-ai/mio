import { sendOpenIdeaDocument as send } from './openidea-document-rpc'
import type { OpenIdeaRoute } from './openidea-editor-route'

export class OpenIdeaDocumentRenewal {
  private timer?: ReturnType<typeof setTimeout>
  private warm = false
  private stopped = false
  private readonly pins = new Set<string>()

  constructor(
    private readonly route: OpenIdeaRoute,
    private readonly handle: string,
    private readonly tick: () => Promise<void>
  ) {}

  private schedule() {
    clearTimeout(this.timer)
    if (this.warm || this.pins.size) {
      this.timer = setTimeout(() => {
        void this.tick()
          .catch(() => {})
          .finally(() => this.schedule())
      }, 10_000)
    }
  }

  setWarm(warm: boolean) {
    this.warm = warm
    this.schedule()
  }

  updatePins(handles: readonly string[], pinned: boolean) {
    if (this.stopped || !handles.length) {
      return
    }
    for (const handle of handles) {
      if (pinned) {
        this.pins.add(handle)
      } else {
        this.pins.delete(handle)
      }
    }
    this.schedule()
    void this.renew().catch(() => {})
  }

  renew() {
    return send(this.route, { kind: 'renew', handle: this.handle, drafts: [...this.pins] })
  }

  stop() {
    this.stopped = true
    this.warm = false
    this.pins.clear()
    clearTimeout(this.timer)
  }
}
