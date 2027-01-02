import { MAX_TIMER_DELAY_MS, isSafeTimerDelayMs } from '../../../shared/concurrency/timer-delay'
import {
  SKILL_INSTALL_RPC_ERROR_CODE,
  SkillInstallFailureSchema
} from '../../../shared/skills/installation/skill-install-failure'
import { TerminalUnavailableCauseSchema } from '../../../shared/terminal/runtime-policy/terminal-unavailable-cause'
import { TERMINAL_UNAVAILABLE_ERROR_CODE as TERMINAL_UNAVAILABLE_RPC_ERROR_CODE } from '../../../shared/remote-runtime/protocol/runtime-capability-degradation'
import {
  RelayErrorCode,
  type JsonRpcMessage,
  type JsonRpcRequest,
  type JsonRpcResponse
} from '../wire/protocol'
import {
  RELAY_TO_CLIENT_REQUEST_TIMEOUT_MS,
  RESPONSE_OVER_CAPACITY_MESSAGE,
  type MethodHandler,
  type PendingRelayRequest,
  type RequestContext
} from './dispatcher-contract'

export abstract class RelayDispatcherRpcRouting {
  private readonly requestHandlers = new Map<string, MethodHandler>()
  private readonly pendingRelayRequests = new Map<number, PendingRelayRequest>()
  private readonly requestAborts = new Map<string, AbortController>()
  private nextRequestId = 1
  protected closed = false
  protected disposed = false

  protected abstract sendRpc(msg: JsonRpcRequest | JsonRpcResponse, onSettled?: () => void): boolean

  onRequest(method: string, handler: MethodHandler): void {
    this.requestHandlers.set(method, handler)
  }

  protected handleMessage(msg: JsonRpcMessage): void {
    if ('id' in msg && 'method' in msg) {
      void this.handleRequest(msg)
    } else if ('id' in msg && ('result' in msg || 'error' in msg)) {
      this.handleResponse(msg)
    } else if (!('id' in msg) && msg.method === 'rpc.cancel') {
      // Match string request ids against the numeric cancellation id.
      this.requestAborts.get(String(Number(msg.params?.id)))?.abort()
    }
  }

  protected abortRequests(): void {
    const controllers = Array.from(this.requestAborts.values())
    this.requestAborts.clear()
    for (const controller of controllers) {
      controller.abort()
    }
  }

  protected disposeRequests(): void {
    for (const [id, pending] of this.pendingRelayRequests) {
      clearTimeout(pending.timer)
      pending.reject(new Error('Relay dispatcher disposed'))
      this.pendingRelayRequests.delete(id)
    }
    this.abortRequests()
  }

  requestPrimary(
    method: string,
    params?: Record<string, unknown>,
    options?: { timeoutMs?: number }
  ): Promise<unknown> {
    if (this.disposed || this.closed) {
      return Promise.reject(new Error('Relay client is not connected'))
    }
    const timeoutMs = options?.timeoutMs ?? RELAY_TO_CLIENT_REQUEST_TIMEOUT_MS
    if (!isSafeTimerDelayMs(timeoutMs)) {
      return Promise.reject(
        new Error(`Request timeout must be an integer between 0 and ${MAX_TIMER_DELAY_MS}ms`)
      )
    }
    const id = this.nextRequestId++
    const msg: JsonRpcRequest = {
      jsonrpc: '2.0',
      id,
      method,
      ...(params !== undefined ? { params } : {})
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRelayRequests.delete(id)
        reject(new Error(`Request "${method}" timed out after ${timeoutMs}ms`))
      }, timeoutMs)
      this.pendingRelayRequests.set(id, { resolve, reject, timer })
      if (!this.sendRpc(msg)) {
        clearTimeout(timer)
        this.pendingRelayRequests.delete(id)
        reject(new Error(`Request "${method}" exceeded the relay control transport capacity`))
      }
    })
  }

  private handleResponse(msg: JsonRpcResponse): void {
    const pending = this.pendingRelayRequests.get(msg.id)
    if (!pending) {
      return
    }
    clearTimeout(pending.timer)
    this.pendingRelayRequests.delete(msg.id)
    if (msg.error) {
      const error = new Error(msg.error.message) as Error & { code?: number; data?: unknown }
      error.code = msg.error.code
      error.data = msg.error.data
      pending.reject(error)
      return
    }
    pending.resolve(msg.result)
  }

  private async handleRequest(req: JsonRpcRequest): Promise<void> {
    const handler = this.requestHandlers.get(req.method)
    if (!handler) {
      this.sendResponse({
        jsonrpc: '2.0',
        id: req.id,
        error: { code: -32601, message: `Method not found: ${req.method}` }
      })
      return
    }

    const key = String(req.id)
    const controller = new AbortController()
    this.requestAborts.set(key, controller)
    const closedAtStart = this.closed
    const context: RequestContext = {
      clientId: 1,
      isStale: () => this.closed !== closedAtStart || controller.signal.aborted,
      signal: controller.signal
    }
    const settle = (): void => {
      this.requestAborts.delete(key)
    }
    try {
      const result = await handler(req.params ?? {}, context)
      if (context.isStale()) {
        settle()
        return
      }
      this.sendResponse({ jsonrpc: '2.0', id: req.id, result: result ?? null }, settle)
    } catch (err) {
      if (context.isStale()) {
        settle()
        return
      }
      const message = err instanceof Error ? err.message : String(err)
      const errorCode = (err as { code?: unknown }).code
      const capacityCodes: Record<string, number> = {
        git_grep_record_capacity: RelayErrorCode.GitGrepRecordCapacity,
        markdown_document_listing_capacity: RelayErrorCode.MarkdownListingCapacity,
        directory_listing_capacity: RelayErrorCode.DirectoryListingCapacity
      }
      const code =
        typeof errorCode === 'number'
          ? errorCode
          : typeof errorCode === 'string'
            ? (capacityCodes[errorCode] ?? -32000)
            : -32000
      // Allowlist and validate error data by code so handlers cannot leak arbitrary internals.
      const structured =
        errorCode === SKILL_INSTALL_RPC_ERROR_CODE
          ? SkillInstallFailureSchema.safeParse((err as { data?: unknown }).data)
          : errorCode === TERMINAL_UNAVAILABLE_RPC_ERROR_CODE
            ? TerminalUnavailableCauseSchema.safeParse((err as { data?: unknown }).data)
            : null
      const data = structured?.success === true ? structured.data : undefined
      this.sendResponse(
        {
          jsonrpc: '2.0',
          id: req.id,
          error: { code, message, ...(data === undefined ? {} : { data }) }
        },
        settle
      )
    }
  }

  private sendResponse(msg: JsonRpcResponse, onSettled?: () => void): void {
    if (this.sendRpc(msg, onSettled)) {
      return
    }
    // Fail only this request. If even the small error cannot fit, let the host time out.
    const accepted = this.sendRpc(
      {
        jsonrpc: '2.0',
        id: msg.id,
        error: {
          code: RelayErrorCode.ResponseOverCapacity,
          message: RESPONSE_OVER_CAPACITY_MESSAGE
        }
      },
      onSettled
    )
    if (!accepted) {
      onSettled?.()
    }
  }
}
