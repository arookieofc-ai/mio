import { defineMethod } from '../../core'
import { answerDesktopReveal } from '../../../terminal/focus/local-desktop-reveal'
import {
  TerminalReveal,
  TerminalRevealReply
} from '../../../../../shared/rpc-contract/terminal/terminal-unary-params'

export const TERMINAL_REVEAL_METHODS = [
  defineMethod({
    // Keep reveal separate from host-side focus: only the desktop showing a remote pane can reveal it (#24688).
    name: 'terminal.reveal',
    permission: 'workspace',
    params: TerminalReveal,
    handler: async (params, { runtime, clientKind, signal }) => {
      // Local callers may move this window; paired callers need explicit host-navigation intent through focus.
      if (clientKind !== undefined) {
        throw Object.assign(
          new Error('terminal.reveal is available only to callers on this machine.'),
          { code: 'forbidden' }
        )
      }
      return {
        reveal: await runtime.revealTerminalPane(
          {
            worktreeId: params.worktreeId,
            tabId: params.tabId,
            leafId: params.leafId ?? null,
            executionHostId: params.executionHostId ?? null,
            expiresAt: params.expiresAt
          },
          signal
        )
      }
    }
  }),
  defineMethod({
    name: 'terminal.revealReply',
    permission: 'workspace',
    params: TerminalRevealReply,
    handler: async (reply, { runtime, localDesktop }) => {
      if (!localDesktop) {
        throw Object.assign(new Error('A local desktop must answer the reveal.'), {
          code: 'forbidden'
        })
      }
      answerDesktopReveal(runtime, reply)
      return {}
    }
  })
]
