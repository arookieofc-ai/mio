import { afterEach, describe, expect, it, vi } from 'vitest'
import { toEditorModelUri } from './editor-model-uri'

const OWNER = 'owner'
const OWNED_AUTHORITY = 'vscode-remote://f5674cd40522f862'
const OWNED_UNC_AUTHORITY = `${OWNED_AUTHORITY}-unc`

function usePlatform(userAgent: 'Windows' | 'Linux'): void {
  vi.stubGlobal('navigator', { userAgent })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('toEditorModelUri', () => {
  it('matches Monaco on Windows drive paths', () => {
    usePlatform('Windows')
    expect(toEditorModelUri('C:\\Users\\Dev\\File.ts')).toBe('file:///c%3A/Users/Dev/File.ts')
    expect(toEditorModelUri('C:/Users/Dev/File.ts', OWNER)).toBe(
      `${OWNED_AUTHORITY}/c%3A/Users/Dev/File.ts`
    )
    expect(toEditorModelUri('file:///C:/Users/Dev/a%20b.ts#frag')).toBe(
      'file:///c%3A/Users/Dev/a%20b.ts#frag'
    )
  })

  it('matches Monaco on UNC paths and preserves owner identity', () => {
    usePlatform('Windows')
    expect(toEditorModelUri('\\\\server\\share\\file.ts')).toBe('file://server/share/file.ts')
    expect(toEditorModelUri('\\\\server\\share\\file.ts', OWNER)).toBe(
      `${OWNED_UNC_AUTHORITY}/server/share/file.ts`
    )
    expect(toEditorModelUri('file://server/share/dir/a%23b.ts?x=1#frag')).toBe(
      'file://server/share/dir/a%23b.ts#frag'
    )
  })

  it('matches Monaco on POSIX paths and literal percent encoding', () => {
    usePlatform('Linux')
    expect(toEditorModelUri('/home/user/a b#c?.ts')).toBe('file:///home/user/a%20b%23c%3F.ts')
    expect(toEditorModelUri('/home/user/100%.ts')).toBe('file:///home/user/100%25.ts')
    expect(toEditorModelUri('/home/user/a%20b.ts')).toBe('file:///home/user/a%2520b.ts')
  })

  it('matches Monaco when POSIX hosts see Windows-shaped path text', () => {
    usePlatform('Linux')
    expect(toEditorModelUri('C:\\Users\\Dev\\File.ts')).toBe('file:///c%3A%5CUsers%5CDev%5CFile.ts')
    expect(toEditorModelUri('\\\\server\\share\\file.ts')).toBe(
      'file:///%5C%5Cserver%5Cshare%5Cfile.ts'
    )
    expect(toEditorModelUri('//server/share/file.ts', OWNER)).toBe(
      `${OWNED_UNC_AUTHORITY}/server/share/file.ts`
    )
  })

  it('preserves file fragments, owned schemes, queries, and Unicode encoding', () => {
    usePlatform('Windows')
    expect(toEditorModelUri('file:///home/user/a%20b.ts#frag')).toBe(
      'file:///home/user/a%20b.ts#frag'
    )
    expect(toEditorModelUri('vscode-remote://0123456789abcdef-unc/server/a%20b.ts#frag')).toBe(
      'vscode-remote://0123456789abcdef-unc/server/a%20b.ts#frag'
    )
    expect(
      toEditorModelUri('vscode-remote://0123456789abcdef-unc/server/a%20b.ts#frag', OWNER)
    ).toBe(`${OWNED_UNC_AUTHORITY}/server/a%20b.ts`)
    expect(
      toEditorModelUri('vscode-remote://Author:Pass@Host:443/foo/a%20b.ts?q=x%20y#f%20g')
    ).toBe('vscode-remote://Author:Pass@host:443/foo/a%20b.ts?q%3Dx%20y#f%20g')
    expect(toEditorModelUri('/tmp/a+b%25c.ts', OWNER)).toBe(`${OWNED_AUTHORITY}/tmp/a%2Bb%2525c.ts`)
  })
})
