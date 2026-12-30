import type { AvatarImageAgent, AvatarImageAgentStatus } from './avatar-generation-contract'

/** Prefer the current pick, then the saved agent, while each is signed in. */
export function pickAvatarAgent(
  agents: readonly AvatarImageAgentStatus[],
  chosen: AvatarImageAgent | null | undefined,
  remembered?: AvatarImageAgent | null
): AvatarImageAgent | null {
  const ready = agents.filter((entry) => entry.status === 'ready')
  return (
    ready.find((entry) => entry.agent === chosen)?.agent ??
    ready.find((entry) => entry.agent === remembered)?.agent ??
    ready[0]?.agent ??
    null
  )
}
