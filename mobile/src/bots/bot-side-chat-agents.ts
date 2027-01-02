/** What a bot's + menu offers for a side chat, generic over a host's agent and reason vocabularies. */
export type MobileBotNewChatAgent<Reason, Agent extends string> = {
  agent: Agent
  unavailable?: Reason
}

function ownAgentFirst<Reason, Agent extends string>(
  agent: Agent,
  entries: readonly MobileBotNewChatAgent<Reason, Agent>[]
): MobileBotNewChatAgent<Reason, Agent>[] {
  return [
    ...entries.filter((entry) => entry.agent === agent),
    ...entries.filter((entry) => entry.agent !== agent)
  ]
}

function listsOwnOrStartable<Reason, Agent extends string>(
  agent: Agent,
  entries: readonly MobileBotNewChatAgent<Reason, Agent>[]
): boolean {
  return entries.some((entry) => entry.agent === agent || !entry.unavailable)
}

/** A bot's side chats from another client's read: its own agent first, added when none listed starts. */
export function hostBotSideChatAgents<Reason, Agent extends string>(
  bot: { agent: Agent },
  hostAgents: readonly MobileBotNewChatAgent<Reason, Agent>[] | null
): MobileBotNewChatAgent<Reason, Agent>[] {
  const listed = ownAgentFirst(bot.agent, hostAgents ?? [])
  return listsOwnOrStartable(bot.agent, listed) ? listed : [{ agent: bot.agent }, ...listed]
}
