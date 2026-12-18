import { describe, expect, it } from 'vitest'
import { parseFileUriPath } from './osc7-file-uri'

describe('parseFileUriPath Windows UNC parsing', () => {
  it('rejects mixed-separator and percent-encoded UNC file URIs', () => {
    for (const mixedUnc of [
      'file:///%5Cattacker.example%5Cshare',
      'file://localhost/%5Cattacker.example/share'
    ]) {
      expect(parseFileUriPath(mixedUnc, { pathFlavor: 'win32' })).toBeNull()
    }
  })

  it('keeps WSL UNC and normal local file URIs working', () => {
    expect(
      parseFileUriPath('file:////wsl.localhost/Ubuntu/home/dev', { pathFlavor: 'win32' })
    ).toBe('//wsl.localhost/Ubuntu/home/dev')
    expect(parseFileUriPath('file:///C:/Users/dev', { pathFlavor: 'win32' })).toBe('C:/Users/dev')
  })
})
