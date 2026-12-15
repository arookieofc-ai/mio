import { afterEach, describe, expect, it, vi } from 'vitest'
import { MIO_AGENT_SESSION_ID_ENV } from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import type { HandlerContext } from '../dispatch/dispatch'
import { BOT_REPLY_HANDLERS } from '../bots/bot-reply'
import { GOOGLE_WRITE_HANDLERS } from '../google/google-write'
import { JIRA_HANDLERS } from '../jira/jira'
import { getOptionalStructuredMessagePayload } from '../orchestration/messages/message-payload'
import { REPEATED_FLAG_SEPARATOR } from './args'
import { getOptionalJsonFlag, getPresentNonBlankRepeatedStringFlag } from './flags'

const MIXED_FILES = `report.txt${REPEATED_FLAG_SEPARATOR}`

function context(flags: Record<string, string | boolean>) {
  const call = vi.fn()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: handlers read only these fields before refusing.
  const ctx = {
    flags: new Map(Object.entries(flags)),
    client: { call },
    cwd: '/unused',
    json: true
  } as unknown as HandlerContext
  return { ctx, call }
}

describe('a present but blank flag value is refused, not dropped', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('refuses a blank JSON flag instead of reading it as absent', () => {
    expect(getOptionalJsonFlag(new Map(), 'payload')).toBeUndefined()
    expect(getOptionalJsonFlag(new Map([['payload', '{"outcome":"succeeded"}']]), 'payload')).toBe(
      '{"outcome":"succeeded"}'
    )
    expect(() => getOptionalJsonFlag(new Map([['payload', '']]), 'payload')).toThrow(
      'Missing value for --payload'
    )
    expect(() => getOptionalStructuredMessagePayload(new Map([['payload', '']]))).toThrow(
      'Missing value for --payload'
    )
  })

  it('refuses a blank repeated file flag, including one blank among real files', () => {
    expect(getPresentNonBlankRepeatedStringFlag(new Map(), 'file')).toEqual([])
    expect(getPresentNonBlankRepeatedStringFlag(new Map([['file', 'a.txt']]), 'file')).toEqual([
      'a.txt'
    ])
    expect(() => getPresentNonBlankRepeatedStringFlag(new Map([['file', '']]), 'file')).toThrow(
      'Missing value for --file'
    )
    expect(() =>
      getPresentNonBlankRepeatedStringFlag(new Map([['file', MIXED_FILES]]), 'file')
    ).toThrow('Missing value for --file')
  })

  it('refuses a blank --attach on gmail draft before any runtime call', async () => {
    for (const attach of ['', MIXED_FILES]) {
      const { ctx, call } = context({ body: 'See the report', attach })
      await expect(GOOGLE_WRITE_HANDLERS['gmail draft']!(ctx)).rejects.toThrow(
        'Missing value for --attach'
      )
      expect(call).not.toHaveBeenCalled()
    }
  })

  it('refuses a blank --file on bot reply before anything posts', async () => {
    vi.stubEnv(MIO_AGENT_SESSION_ID_ENV, 'session-1')
    const { ctx, call } = context({ text: 'Report is ready', file: '' })
    await expect(BOT_REPLY_HANDLERS['bot reply']!(ctx)).rejects.toThrow('Missing value for --file')
    expect(call).not.toHaveBeenCalled()
  })

  it('refuses a blank --fields-json before reading the Jira body', async () => {
    const { ctx, call } = context({
      project: 'PROJ',
      type: '10001',
      title: 'Title',
      'fields-json': ''
    })
    await expect(JIRA_HANDLERS['jira create']!(ctx)).rejects.toThrow(
      'Missing value for --fields-json'
    )
    expect(call).not.toHaveBeenCalled()
  })
})
