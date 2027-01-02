import { randomUUID } from 'node:crypto'
import type { MioRuntimeWithFocusTerminal } from './focus-terminal'
import type {
  TerminalPaneRevealTarget,
  TerminalPaneRevealRequest,
  TerminalPaneRevealReply
} from '../../../../shared/workspace-layout/terminal-surfaces/terminal-pane-reveal'

type Desktop = {
  send: (request: TerminalPaneRevealRequest) => void
  cancel: (requestId: string) => void
  replies: Map<string, (revealed: boolean) => void>
}

const desktops = new WeakMap<MioRuntimeWithFocusTerminal, Desktop>()

export function attachDesktopReveal(
  runtime: MioRuntimeWithFocusTerminal,
  send: Desktop['send'],
  cancel: Desktop['cancel']
): () => void {
  const desktop: Desktop = { send, cancel, replies: new Map() }
  const previous = desktops.get(runtime)
  desktops.set(runtime, desktop)
  for (const finish of previous?.replies.values() ?? []) {
    finish(false)
  }
  return () => {
    if (desktops.get(runtime) === desktop) {
      desktops.delete(runtime)
    }
    for (const finish of desktop.replies.values()) {
      finish(false)
    }
  }
}

export function answerDesktopReveal(
  runtime: MioRuntimeWithFocusTerminal,
  reply: TerminalPaneRevealReply
): void {
  desktops.get(runtime)?.replies.get(reply.requestId)?.(reply.revealed)
}

export async function revealOnDesktop(
  runtime: MioRuntimeWithFocusTerminal,
  target: TerminalPaneRevealTarget,
  signal?: AbortSignal
): Promise<boolean> {
  const desktop = desktops.get(runtime)
  const now = Date.now()
  const expiresAt = Math.min(target.expiresAt ?? Infinity, now + 5000)
  if (!desktop || signal?.aborted || expiresAt <= now) {
    return false
  }
  const requestId = randomUUID()
  return new Promise<boolean>((resolve) => {
    const cancel = () => {
      finish(false)
      try {
        desktop.cancel(requestId)
      } catch {
        // The stream can close before the abort reaches it. The desktop enforces the same expiry.
      }
    }
    const timer = setTimeout(cancel, expiresAt - now)
    function finish(revealed: boolean): void {
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      desktop?.replies.delete(requestId)
      resolve(revealed && Date.now() < expiresAt)
    }
    desktop.replies.set(requestId, finish)
    signal?.addEventListener('abort', cancel, { once: true })
    try {
      desktop.send({ ...target, requestId, expiresAt })
    } catch {
      finish(false)
    }
  })
}
