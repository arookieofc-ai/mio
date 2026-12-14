const MAGPIE_AGENT_ALIASES: Readonly<Record<string, readonly string[]>> = {
  antigravity: ['antigravity', 'agy-acp', 'agy-cli']
}

export function magpieAgentMatchesProvider(accountAgent: string, provider: string): boolean {
  const normalizedAccount = accountAgent.trim().toLowerCase()
  const normalizedProvider = provider.trim().toLowerCase()
  if (normalizedAccount === normalizedProvider) {
    return true
  }
  const aliases = MAGPIE_AGENT_ALIASES[normalizedProvider]
  return aliases ? aliases.includes(normalizedAccount) : false
}
