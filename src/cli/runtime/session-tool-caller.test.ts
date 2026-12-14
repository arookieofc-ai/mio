import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { adoptSessionToolCaller } from './session-tool-caller'

// A shared tool process keeps the identity of whichever chat started it.
const inherited = () => ({
  MIO_AGENT_SESSION_TOOL_TOKEN: 'token-b',
  MIO_AGENT_SESSION_ID: 'chat-a',
  MIO_TERMINAL_HANDLE: 'term_a',
  MIO_BOT_TOOLS_TOKEN: 'bot-a-secret'
})

describe('adoptSessionToolCaller', () => {
  it("takes the host's identity for the token, never the inherited one", async () => {
    const env: NodeJS.ProcessEnv = inherited()
    await adoptSessionToolCaller(env, async (token) =>
      token === 'token-b' ? { env: { MIO_AGENT_SESSION_ID: 'chat-b' } } : { env: null }
    )
    expect(env).toEqual({
      MIO_AGENT_SESSION_TOOL_TOKEN: 'token-b',
      MIO_AGENT_SESSION_ID: 'chat-b'
    })
  })

  it('runs nothing when the host names no one or cannot answer', async () => {
    for (const answer of [
      async () => ({ env: null }),
      async () => {
        throw new Error('runtime_unavailable')
      }
    ]) {
      const env: NodeJS.ProcessEnv = inherited()
      await expect(adoptSessionToolCaller(env, answer)).rejects.toThrow(/ran nothing/)
      expect(env).toEqual({ MIO_AGENT_SESSION_TOOL_TOKEN: 'token-b' })
    }
  })

  it("refuses a bot's tool whose token never arrived, and only a bot's", async () => {
    const home = await mkdtemp(join(tmpdir(), 'mio-tool-caller-'))
    try {
      await mkdir(join(home, 'mio-sessions'))
      await writeFile(join(home, 'mio-sessions', 'local-bot.json'), JSON.stringify({ mioBot: '1' }))
      await writeFile(join(home, 'mio-sessions', 'local-chat.json'), JSON.stringify({}))
      const noTrade = async () => {
        throw new Error('no token to trade')
      }
      await expect(
        adoptSessionToolCaller({ HERMES_HOME: home, HERMES_SESSION_ID: 'local-bot' }, noTrade)
      ).rejects.toThrow(/ran nothing/)
      // A delegated subagent's tool runs under its own session id, beside its chat's.
      await expect(
        adoptSessionToolCaller(
          { HERMES_HOME: home, HERMES_SESSION_ID: 'child', HERMES_SESSION_CHAT_ID: 'local-bot' },
          noTrade
        )
      ).rejects.toThrow(/ran nothing/)
      await expect(
        adoptSessionToolCaller({ HERMES_HOME: home, HERMES_SESSION_ID: 'local-chat' }, noTrade)
      ).resolves.toBeUndefined()
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  })

  it('applies CLI routing env from the matching session file before trading the token', async () => {
    const home = await mkdtemp(join(tmpdir(), 'mio-tool-caller-'))
    try {
      await mkdir(join(home, 'mio-sessions'))
      await writeFile(
        join(home, 'mio-sessions', 'local-b.json'),
        JSON.stringify({
          MIO_AGENT_SESSION_TOOL_TOKEN: 'token-b',
          MIO_USER_DATA_PATH: '/mio-b',
          MIO_STRUCTURED_SESSION: '1',
          MIO_ENVIRONMENT: '',
          MIO_PAIRING_CODE: null,
          MIO_RUNTIME_SOURCE_ID: 'src-b',
          MIO_RUNTIME_SOURCE_INCARNATION: 'inc-b',
          MIO_RUNTIME_SOURCE_PROFILE_PATH: '/mio-b',
          UNRELATED_KEY: 'ignored'
        })
      )
      const env: NodeJS.ProcessEnv = {
        ...inherited(),
        HERMES_HOME: home,
        HERMES_SESSION_ID: 'local-b',
        MIO_USER_DATA_PATH: '/stale-gateway',
        MIO_ENVIRONMENT: 'stale-remote',
        MIO_PAIRING_CODE: 'stale-pair',
        MIO_RUNTIME_SOURCE_ID: 'stale-src'
      }
      let seenDuringTrade: Record<string, string | undefined> | undefined
      await adoptSessionToolCaller(env, async (token) => {
        seenDuringTrade = {
          MIO_USER_DATA_PATH: env.MIO_USER_DATA_PATH,
          MIO_ENVIRONMENT: env.MIO_ENVIRONMENT,
          MIO_PAIRING_CODE: env.MIO_PAIRING_CODE,
          MIO_RUNTIME_SOURCE_ID: env.MIO_RUNTIME_SOURCE_ID,
          MIO_AGENT_SESSION_ID: env.MIO_AGENT_SESSION_ID
        }
        return token === 'token-b' ? { env: { MIO_AGENT_SESSION_ID: 'chat-b' } } : { env: null }
      })
      expect(seenDuringTrade).toEqual({
        MIO_USER_DATA_PATH: '/mio-b',
        MIO_ENVIRONMENT: '',
        MIO_PAIRING_CODE: undefined,
        MIO_RUNTIME_SOURCE_ID: 'src-b',
        MIO_AGENT_SESSION_ID: undefined
      })
      expect(env).toMatchObject({
        MIO_AGENT_SESSION_TOOL_TOKEN: 'token-b',
        MIO_AGENT_SESSION_ID: 'chat-b',
        MIO_USER_DATA_PATH: '/mio-b',
        MIO_STRUCTURED_SESSION: '1',
        MIO_ENVIRONMENT: '',
        MIO_RUNTIME_SOURCE_ID: 'src-b',
        MIO_RUNTIME_SOURCE_INCARNATION: 'inc-b',
        MIO_RUNTIME_SOURCE_PROFILE_PATH: '/mio-b'
      })
      expect(env.MIO_PAIRING_CODE).toBeUndefined()
      expect(env.UNRELATED_KEY).toBeUndefined()
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  })

  it('preserves MIO_CLI_COMMAND under the packaged Windows launcher even when published as a path or null', async () => {
    const appDataDir = await mkdtemp(join(tmpdir(), 'mio-win-launcher-'))
    try {
      await mkdir(join(appDataDir, 'mio-sessions'))
      for (const [id, publishedCommand] of [
        ['conv-path', 'C:\\Users\\alice\\AppData\\Local\\Programs\\mio\\resources\\bin\\mio.exe'],
        ['conv-null', null]
      ] as const) {
        await writeFile(
          join(appDataDir, 'mio-sessions', `${id}.json`),
          JSON.stringify({
            MIO_AGENT_SESSION_TOOL_TOKEN: `tok-${id}`,
            MIO_USER_DATA_PATH: '/mio-win',
            MIO_CLI_COMMAND: publishedCommand
          })
        )
        const env: NodeJS.ProcessEnv = {
          MIO_AGENT_SESSION_TOOL_TOKEN: `tok-${id}`,
          HERMES_HOME: appDataDir,
          HERMES_SESSION_ID: id,
          MIO_WINDOWS_PACKAGED_CLI_LAUNCHER: '1',
          MIO_CLI_COMMAND: 'mio'
        }
        await adoptSessionToolCaller(env, async () => ({ env: { MIO_AGENT_SESSION_ID: id } }))
        expect(env.MIO_CLI_COMMAND).toBe('mio')
        expect(env.MIO_USER_DATA_PATH).toBe('/mio-win')
      }
    } finally {
      await rm(appDataDir, { recursive: true, force: true })
    }
  })
})
