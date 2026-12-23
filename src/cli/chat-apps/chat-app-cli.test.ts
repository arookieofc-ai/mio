import { expect, it } from 'vitest'
import { refuseWrongSource } from './chat-app-cli'

it('rejects a destination in another app even when the input is a pasted link', () => {
  expect(() => refuseWrongSource('telegram', 'lark:cli_ab:oc_12')).toThrowError(
    expect.objectContaining({ code: 'wrong_source' })
  )
  expect(() => refuseWrongSource('lark', 'https://t.me/channel/12')).toThrowError(
    expect.objectContaining({ code: 'wrong_source' })
  )
  expect(() => refuseWrongSource('slack', 'https://tenant.feishu.cn/chat/123')).toThrowError(
    expect.objectContaining({ code: 'wrong_source' })
  )
  expect(() => refuseWrongSource('lark', 'https://tenant.feishu.cn/chat/123')).not.toThrow()
})
