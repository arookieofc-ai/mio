import { expect, it } from 'vitest'
import type { MobileFilePreviewHref } from '../../files/preview/mobile-file-preview-route'
import { openBotItemFile } from './bot-item-file-open'

function open(path: string): { pushed: MobileFilePreviewHref[]; toasts: string[] } {
  const pushed: MobileFilePreviewHref[] = []
  const toasts: string[] = []
  openBotItemFile({
    path,
    router: { push: (href) => pushed.push(href) },
    hostId: 'host-1',
    worktreeId: 'bot-home',
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the opener only calls t(key, fallback, vars).
    t: ((_key: string, fallback: string) => fallback) as never,
    toast: (message) => toasts.push(message),
    onRequestClose: () => {}
  })
  return { pushed, toasts }
}

it('opens notes.md at its line for an item link to notes.md:12', () => {
  const { pushed, toasts } = open('notes.md:12')
  expect(toasts).toEqual([])
  expect(pushed.map((href) => href.params)).toEqual([
    expect.objectContaining({ relativePath: 'notes.md', name: 'notes.md', line: '12' })
  ])
})

it('opens Windows-separated links in the folder and refuses drive and UNC paths', () => {
  const dotted = open('.\\notes.md')
  expect(dotted.toasts).toEqual([])
  expect(dotted.pushed[0]?.params).toMatchObject({ relativePath: 'notes.md', name: 'notes.md' })

  const nested = open('docs\\plan.md')
  expect(nested.pushed[0]?.params).toMatchObject({ relativePath: 'docs\\plan.md', name: 'plan.md' })

  for (const outside of [
    'C:\\bots\\home\\notes.md',
    'c:/bots/notes.md',
    '\\\\srv\\share\\a.md',
    '\\notes.md'
  ]) {
    const refused = open(outside)
    expect(refused.pushed).toEqual([])
    expect(refused.toasts).toEqual(["{{path}} isn't in this bot's folder"])
  }

  // A POSIX name with a colon is not a drive path.
  expect(open('a:b.md').pushed[0]?.params).toMatchObject({ relativePath: 'a:b.md' })
})
