import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setMainHttpClient } from '../../network/http-client'
import {
  ensureScrcpyServerJar,
  isScrcpyServerJarReady,
  scrcpyServerJarPath
} from './scrcpy-server-download'
import { SCRCPY_SERVER_VERSION } from './scrcpy-server-deploy'

const state = vi.hoisted(() => ({ root: '' }))
vi.mock('../../../shared/app-lifecycle/app-environment', () => ({
  getAppEnvironment: () => ({ getPath: () => state.root })
}))

const DOWNLOAD_URL = `https://github.com/Genymobile/scrcpy/releases/download/v${SCRCPY_SERVER_VERSION}/scrcpy-server-v${SCRCPY_SERVER_VERSION}`
const ASSET_URL = 'https://objects.githubusercontent.com/scrcpy-server.jar'

type FetchImpl = (url: string, init?: RequestInit) => Promise<Response>

function stubMainHttpFetch(fetch: FetchImpl): string[] {
  const asked: string[] = []
  setMainHttpClient({
    fetch: (url, init) => {
      asked.push(url)
      return fetch(url, init)
    },
    proxySession: () => null
  })
  return asked
}

function redirectResponse(location: string): Response {
  return new Response(null, { status: 302, headers: { location } })
}

beforeEach(async () => {
  state.root = await mkdtemp(join(tmpdir(), 'mio-scrcpy-download-'))
})

afterEach(async () => {
  setMainHttpClient(null)
  vi.restoreAllMocks()
  await rm(state.root, { recursive: true, force: true })
})

describe('scrcpy server download', () => {
  it('follows the release redirect through the app HTTP client and caches the body', async () => {
    const bytes = new Uint8Array(12_000).fill(7)
    const asked = stubMainHttpFetch((url) =>
      Promise.resolve(url === DOWNLOAD_URL ? redirectResponse(ASSET_URL) : new Response(bytes))
    )

    const jarPath = await ensureScrcpyServerJar()

    expect(asked).toEqual([DOWNLOAD_URL, ASSET_URL])
    expect(jarPath).toBe(scrcpyServerJarPath())
    expect(Buffer.compare(await readFile(jarPath), Buffer.from(bytes))).toBe(0)
  })

  it('refuses a redirect that downgrades to http', async () => {
    stubMainHttpFetch(() => Promise.resolve(redirectResponse('http://objects.example/scrcpy.jar')))

    await expect(ensureScrcpyServerJar()).rejects.toThrow(/non-https redirect/)
  })

  it('rejects after too many redirects', async () => {
    stubMainHttpFetch(() => Promise.resolve(redirectResponse(ASSET_URL)))

    await expect(ensureScrcpyServerJar()).rejects.toThrow(/too many redirects/)
    expect(await isScrcpyServerJarReady()).toBe(false)
  })

  it('rejects a non-200 response and leaves no partial jar behind', async () => {
    stubMainHttpFetch(() => Promise.resolve(new Response(null, { status: 404 })))

    await expect(ensureScrcpyServerJar()).rejects.toThrow(/HTTP 404/)
    expect(await stat(scrcpyServerJarPath()).catch(() => null)).toBeNull()
  })

  it('keeps concurrent callers waiting for the complete JAR', async () => {
    let release: ((response: Response) => void) | null = null
    const gate = new Promise<Response>((resolve) => {
      release = resolve
    })
    const fetchMock = vi.fn(() => gate)
    setMainHttpClient({ fetch: fetchMock, proxySession: () => null })

    const first = ensureScrcpyServerJar()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    const completed: string[] = []
    const waiting = Array.from({ length: 2 }, () =>
      ensureScrcpyServerJar().then((path) => {
        completed.push(path)
        return path
      })
    )
    await new Promise<void>((resolve) => setImmediate(resolve))
    try {
      expect(await isScrcpyServerJarReady()).toBe(false)
      expect(completed).toEqual([])
    } finally {
      release!(new Response(new Uint8Array(65_536).fill(1)))
      await Promise.all([first, ...waiting])
    }

    const path = scrcpyServerJarPath()
    expect(completed).toEqual([path, path])
    expect((await readFile(path)).byteLength).toBe(65_536)
    expect(await readdir(dirname(path))).toEqual([basename(path)])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('removes a failed partial download and permits a fresh attempt', async () => {
    let attempt = 0
    setMainHttpClient({
      fetch: () => {
        attempt += 1
        return attempt === 1
          ? Promise.reject(new Error('interrupted'))
          : Promise.resolve(new Response(new Uint8Array(32_768).fill(3)))
      },
      proxySession: () => null
    })

    await expect(ensureScrcpyServerJar()).rejects.toThrow('interrupted')
    expect(await isScrcpyServerJarReady()).toBe(false)
    expect(await readdir(dirname(scrcpyServerJarPath()))).toEqual([])

    expect((await readFile(await ensureScrcpyServerJar())).byteLength).toBe(32_768)
  })
})
