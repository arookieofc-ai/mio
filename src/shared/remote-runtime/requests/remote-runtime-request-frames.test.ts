import { describe, expect, it } from 'vitest'
import {
  parseRemoteRuntimeJsonText,
  parseRemoteRuntimeReplyText,
  parseRemoteRuntimeRpcFrame
} from './remote-runtime-request-frames'

function replyWithZeros(count: number): string {
  return JSON.stringify({
    id: 'req-1',
    ok: true,
    result: Array.from({ length: count }, () => 0),
    _meta: { runtimeId: 'r' }
  })
}

describe('remote runtime reply parsing', () => {
  it('accepts a reply between the request and reply token limits', () => {
    const reply = replyWithZeros(300_000)
    expect(() => parseRemoteRuntimeJsonText(reply)).toThrow()
    expect(parseRemoteRuntimeReplyText(reply)).toMatchObject({ id: 'req-1', ok: true })
    expect(parseRemoteRuntimeRpcFrame(reply).type).toBe('response')
  })

  it('still refuses a reply past the reply token limit', () => {
    expect(parseRemoteRuntimeRpcFrame(replyWithZeros(600_000)).type).toBe('error')
  })
})
