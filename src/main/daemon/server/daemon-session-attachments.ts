import { performance } from 'node:perf_hooks'
import type { TerminalHost } from '../terminal-host/terminal-host'

export class DaemonSessionAttachments {
  private readonly clientIdBySessionId = new Map<string, string>()
  private readonly tokenBySessionId = new Map<string, symbol>()
  private readonly lastInputAtBySessionId = new Map<string, number>()
  private change?: { revision: number; sessionId: string }

  constructor(private readonly host: TerminalHost) {}

  get ownershipChange(): Readonly<{ revision: number; sessionId: string }> | undefined {
    return this.change
  }

  private recordChange(sessionId: string): void {
    this.change = { revision: (this.change?.revision ?? 0) + 1, sessionId }
  }

  attach(sessionId: string, clientId: string, token: symbol): void {
    this.clientIdBySessionId.set(sessionId, clientId)
    this.tokenBySessionId.set(sessionId, token)
    this.recordChange(sessionId)
  }

  private forgetAttachment(sessionId: string): void {
    if (this.clientIdBySessionId.delete(sessionId)) {
      this.recordChange(sessionId)
    }
    this.tokenBySessionId.delete(sessionId)
  }

  clientIdForSession(sessionId: string): string | undefined {
    return this.clientIdBySessionId.get(sessionId)
  }

  recordInput(sessionId: string): void {
    this.lastInputAtBySessionId.set(sessionId, performance.now())
  }

  lastInputAt(sessionId: string): number | undefined {
    return this.lastInputAtBySessionId.get(sessionId)
  }

  clearInput(sessionId: string): void {
    this.lastInputAtBySessionId.delete(sessionId)
  }

  release(sessionId: string): void {
    this.forgetAttachment(sessionId)
    this.lastInputAtBySessionId.delete(sessionId)
  }

  detachSessionForClient(sessionId: string, clientId: string): void {
    if (this.clientIdBySessionId.get(sessionId) !== clientId) {
      return
    }
    const token = this.tokenBySessionId.get(sessionId)
    if (token) {
      this.host.detach(sessionId, token)
    }
    this.forgetAttachment(sessionId)
  }

  detachClientSessions(clientId: string): void {
    const attachments: { sessionId: string; token: symbol }[] = []
    for (const [sessionId, attachedClientId] of this.clientIdBySessionId) {
      if (attachedClientId !== clientId) {
        continue
      }
      const token = this.tokenBySessionId.get(sessionId)
      if (token) {
        attachments.push({ sessionId, token })
      }
      this.forgetAttachment(sessionId)
    }
    if (attachments.length > 0) {
      this.host.detachClients(attachments)
    }
  }
}
