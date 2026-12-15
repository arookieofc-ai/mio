import { expect, it } from 'vitest'
import { routeNativeChatHref } from './native-chat-href-routing'

it.each([
  ['sandbox:/Users/me/My%20Docs/report.md', '/Users/me/My Docs/report.md', null],
  ['sandbox:/D:/work/report.png', 'D:/work/report.png', null],
  ['sandbox:/tmp/a.ts#L12', '/tmp/a.ts', 12]
])('routes the Codex file link %s to its host path', (href, pathText, line) => {
  expect(routeNativeChatHref(href)).toEqual({ kind: 'file', pathText, line })
})

it('does not route a sandbox: link without an absolute path as a file', () => {
  expect(routeNativeChatHref('sandbox://host/a.ts')).toEqual({ kind: 'none' })
})
