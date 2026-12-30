import { expect, it } from 'vitest'
import { botClientMentionToken, botMentionToken, botMentionTokens } from './bot-mention-context'

it('preserves host identity for same-named bots across WSL, relayed and client mentions', () => {
  const bot = { id: 'b1', name: 'Devex' }
  const server = 'relayed-wsl:env1:wsl%3Aubuntu-22.04'
  const wsl = botMentionToken(bot, undefined, 'wsl:my (old) distro')
  expect(wsl).toBe('[Bot: Devex](bot:b1@wsl%3Amy%20%28old%29%20distro)')
  const relay = botMentionToken(bot, undefined, server)
  const client = botClientMentionToken(bot, 'phone-1')
  expect(botMentionTokens([wsl, relay, client, botMentionToken(bot)].join(' '))).toEqual([
    { id: 'b1', name: 'Devex', server: 'wsl:my (old) distro' },
    { id: 'b1', name: 'Devex', server },
    { id: 'b1', name: 'Devex', client: 'phone-1' },
    { id: 'b1', name: 'Devex' }
  ])
  expect(botMentionTokens('[Bot: Devex](bot:b1@%FF) [Bot: Devex](bot:b1@%41)')).toEqual([])
})
