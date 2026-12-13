import { describe, expect, it } from 'vitest'
import { classifyLinkedFile } from './linked-file-classification'

function facts(
  path: string,
  head: Uint8Array,
  overrides: Partial<Parameters<typeof classifyLinkedFile>[0]> = {}
) {
  return {
    names: [path],
    isFile: true,
    isDirectory: false,
    mode: 0o644,
    head,
    ...overrides
  }
}

describe('classifyLinkedFile link-open boundary', () => {
  it('reveals zip-based Windows launchable types added for NTLM and install execution', () => {
    const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04])
    for (const extension of ['pyz', 'pyzw', 'themepack', 'deskthemepack', 'msu']) {
      expect(
        classifyLinkedFile(facts(`C:\\repo\\payload.${extension}`, zip), 'win32', '.COM;.EXE')
      ).toBe('reveal')
    }
  })

  it('shows readable launchable text in the editor instead of running it', () => {
    const text = new TextEncoder().encode('[Theme]\nDisplayName=Test\n')
    expect(classifyLinkedFile(facts('C:\\repo\\evil.theme', text), 'win32', '.COM;.EXE')).toBe(
      'view-as-text'
    )
  })

  it('honors Windows executable spelling cleanup and alternate data streams', () => {
    const text = new TextEncoder().encode('echo off\n')
    expect(classifyLinkedFile(facts('C:\\repo\\run.bat:stream', text), 'win32', '.COM;.EXE')).toBe(
      'view-as-text'
    )
    expect(classifyLinkedFile(facts('C:\\repo\\run.cmd .', text), 'win32', '.COM;.EXE')).toBe(
      'view-as-text'
    )
  })

  it('uses symlink-hop names because the OS opens the target type', () => {
    const text = new TextEncoder().encode('echo off\n')
    expect(
      classifyLinkedFile(
        facts('C:\\repo\\notes.txt', text, {
          names: ['C:\\repo\\notes.txt', 'C:\\repo\\evil.bat']
        }),
        'win32',
        '.COM;.EXE'
      )
    ).toBe('view-as-text')
  })

  it('reveals executable binaries on posix and text scripts on posix', () => {
    const elf = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 2, 1])
    const script = new TextEncoder().encode('#!/bin/sh\nexit 0\n')
    expect(classifyLinkedFile(facts('/repo/tool', elf, { mode: 0o755 }), 'linux', undefined)).toBe(
      'reveal'
    )
    expect(
      classifyLinkedFile(facts('/repo/tool', script, { mode: 0o755 }), 'linux', undefined)
    ).toBe('view-as-text')
  })

  it('keeps ordinary documents openable', () => {
    const pdf = new TextEncoder().encode('%PDF-1.7')
    expect(classifyLinkedFile(facts('C:\\repo\\notes.pdf', pdf), 'win32', '.COM;.EXE')).toBe('open')
  })
})
