import { existsSync, mkdirSync, rmSync, writeFileSync, symlinkSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import type * as NodePath from 'node:path'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { safeRemoveOverlay } from './overlay-mirror'

const tempRoots: string[] = []

afterEach(() => {
  vi.doUnmock('node:fs/promises')
  vi.doUnmock('path')
  vi.restoreAllMocks()
  vi.resetModules()
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe('safeRemoveOverlay', () => {
  it('keeps missing owned paths a silent no-op', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mio-overlay-missing-'))
    tempRoots.push(root)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await safeRemoveOverlay(join(root, 'missing', 'leaf'), join(root, 'missing'))
    expect(warn).not.toHaveBeenCalled()
  })

  it('refuses cleanup through an intermediate symlink and unlinks only a leaf symlink', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mio-overlay-symlink-'))
    tempRoots.push(root)
    const overlay = join(root, 'overlay')
    const outside = join(root, 'outside')
    mkdirSync(overlay)
    mkdirSync(outside)
    const sentinel = join(outside, 'keep.txt')
    writeFileSync(sentinel, 'private sentinel')
    const linked = join(overlay, 'linked')
    symlinkSync(outside, linked, process.platform === 'win32' ? 'junction' : 'dir')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await safeRemoveOverlay(join(linked, 'keep.txt'), overlay)
    expect(existsSync(sentinel)).toBe(true)
    await safeRemoveOverlay(linked, overlay)
    expect(existsSync(linked)).toBe(false)
    expect(existsSync(sentinel)).toBe(true)
  })

  it('removes valid overlay children whose names start with dot-dot', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mio-overlay-root-'))
    tempRoots.push(root)
    const overlayDir = join(root, '..session-overlay')
    mkdirSync(overlayDir, { recursive: true })
    writeFileSync(join(overlayDir, 'marker.txt'), 'overlay')
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await safeRemoveOverlay(overlayDir, root)

    expect(existsSync(overlayDir)).toBe(false)
    expect(warnSpy).not.toHaveBeenCalled()
  })

  it('refuses to remove the overlay root itself', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mio-overlay-root-'))
    tempRoots.push(root)
    const marker = join(root, 'marker.txt')
    writeFileSync(marker, 'root')
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await safeRemoveOverlay(root, root)

    expect(existsSync(marker)).toBe(true)
    expect(warnSpy).toHaveBeenCalledOnce()
  })

  it('refuses parent traversal outside the overlay root', async () => {
    const parent = await mkdtemp(join(tmpdir(), 'mio-overlay-parent-'))
    tempRoots.push(parent)
    const root = join(parent, 'root')
    const outside = join(parent, 'outside')
    mkdirSync(root)
    mkdirSync(outside)
    const marker = join(outside, 'marker.txt')
    writeFileSync(marker, 'outside')
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await safeRemoveOverlay(join(root, '..', 'outside'), root)

    expect(existsSync(marker)).toBe(true)
    expect(warnSpy).toHaveBeenCalledOnce()
  })

  it('refuses Windows overlay targets on a different drive than the root', async () => {
    const lstatMock = vi.fn(async () => ({
      isSymbolicLink: () => false,
      isDirectory: () => false
    }))
    const unlinkMock = vi.fn(async () => {})
    vi.doMock('node:fs/promises', () => ({
      cp: vi.fn(),
      link: vi.fn(),
      lstat: lstatMock,
      readdir: vi.fn(),
      rmdir: vi.fn(),
      symlink: vi.fn(),
      unlink: unlinkMock
    }))
    vi.doMock('path', async () => {
      const path = await vi.importActual<typeof NodePath>('node:path')
      return {
        ...path.win32,
        default: path.win32
      }
    })
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const { safeRemoveOverlay: safeRemoveOverlayWithWinPath } = await import('./overlay-mirror')
    await safeRemoveOverlayWithWinPath(String.raw`D:\users\me\config`, String.raw`C:\mio\overlays`)

    expect(warnSpy).toHaveBeenCalledWith(
      '[overlay-mirror] refusing to remove overlay outside root: target=D:\\users\\me\\config root=C:\\mio\\overlays'
    )
    expect(lstatMock).not.toHaveBeenCalled()
    expect(unlinkMock).not.toHaveBeenCalled()
  })
})
