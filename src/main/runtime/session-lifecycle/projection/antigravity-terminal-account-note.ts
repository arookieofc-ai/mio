import {
  agyTerminalAccount,
  forgetAgyTerminalAccount
} from '../../../antigravity/agy-terminal-authority'

export type AntigravityTerminalAccountNote = {
  account: string
  conversationId: string | null
}

export function resolveAntigravityTerminalAccount(input: {
  paneKey: string | null
  ptyId: string
  conversationId: string | null
  noted: AntigravityTerminalAccountNote | undefined
  unnoted: string
}): string {
  const { paneKey, ptyId, conversationId, noted, unnoted } = input
  const sameInvocation =
    noted !== undefined &&
    (noted.conversationId === null ||
      conversationId === null ||
      noted.conversationId === conversationId)
  const launched =
    paneKey && conversationId ? agyTerminalAccount(paneKey, ptyId, conversationId) : undefined
  return launched ?? (sameInvocation ? noted.account : unnoted)
}

export function forgetAntigravityTerminalAccount(
  ptyId: string,
  notes: Map<string, AntigravityTerminalAccountNote>
): void {
  forgetAgyTerminalAccount(ptyId)
  notes.delete(ptyId)
}
