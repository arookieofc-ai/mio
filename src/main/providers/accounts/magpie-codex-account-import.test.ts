import { describe, expect, it } from 'vitest'
import { parseMagpieCodexLogins } from './magpie-codex-account-import'

function idToken(email: string, accountId: string): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${encode({ alg: 'none' })}.${encode({ email, 'https://api.openai.com/auth': { chatgpt_plan_type: 'plus', chatgpt_account_id: accountId } })}.signature`
}

function login(id: string, email: string, accountId: string, authMode = 'chatgpt') {
  return {
    id,
    agent: 'codex',
    user: email,
    plan: 'plus',
    auth: {
      auth_mode: authMode,
      OPENAI_API_KEY: null,
      tokens: {
        access_token: `access-${id}`,
        refresh_token: `refresh-${id}`,
        id_token: idToken(email, accountId),
        account_id: accountId
      }
    }
  }
}

describe('Magpie Codex login import', () => {
  it('reads OAuth login records and ignores API providers and other agents', () => {
    const result = parseMagpieCodexLogins(
      JSON.stringify([
        login('oauth-1', 'one@example.com', 'account-1'),
        login('api-1', 'api@example.com', 'account-api', 'apikey'),
        { id: 'claude-1', agent: 'claude', auth: {} }
      ])
    )

    expect(result.candidates).toHaveLength(1)
    expect(result.candidates[0]).toMatchObject({
      sourceId: 'oauth-1',
      label: 'one@example.com',
      identity: {
        email: 'one@example.com',
        providerAccountId: 'account-1'
      }
    })
    expect(result.candidates[0].authContents).not.toContain('api@example.com')
    expect(result.ignored).toBe(2)
  })

  it('deduplicates the same OAuth identity before account creation', () => {
    const result = parseMagpieCodexLogins(
      JSON.stringify([
        login('oauth-1', 'one@example.com', 'account-1'),
        login('oauth-duplicate', 'one@example.com', 'account-1')
      ])
    )

    expect(result.candidates).toHaveLength(1)
    expect(result.candidates[0].sourceId).toBe('oauth-1')
    expect(result.ignored).toBe(1)
  })
})
