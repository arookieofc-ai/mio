import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ompProfileSessionsDirs, resolveOmpSessionsDir } from './omp-session-root'

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'omp-session-root-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('omp-session-root', () => {
  it('prefers explicit sessionsDir and rejects root-only paths', async () => {
    const dir = await makeTempDir()
    await expect(resolveOmpSessionsDir({ sessionsDir: dir })).resolves.toBe(dir)
    await expect(resolveOmpSessionsDir({ sessionsDir: '/' })).resolves.toBe('')
  })

  it('uses XDG_DATA_HOME on linux/darwin only when the omp data root exists', async () => {
    const homeDir = await makeTempDir()
    const xdgDir = await makeTempDir()
    const env = { XDG_DATA_HOME: xdgDir }

    await expect(resolveOmpSessionsDir({ homeDir, env, platform: 'linux' })).resolves.toBe(
      join(homeDir, '.omp', 'agent', 'sessions')
    )

    const xdgAppRoot = join(xdgDir, 'omp')
    await mkdir(xdgAppRoot, { recursive: true })

    await expect(resolveOmpSessionsDir({ homeDir, env, platform: 'linux' })).resolves.toBe(
      join(xdgAppRoot, 'sessions')
    )
  })

  it('discovers named profile session dirs in sorted order with XDG precedence', async () => {
    const homeDir = await makeTempDir()
    const xdgDir = await makeTempDir()
    const betaAgent = join(homeDir, '.omp', 'profiles', 'beta', 'agent', 'sessions')
    const alphaAgent = join(homeDir, '.omp', 'profiles', 'alpha', 'agent', 'sessions')
    const alphaXdg = join(xdgDir, 'omp', 'profiles', 'alpha', 'sessions')
    await Promise.all([
      mkdir(betaAgent, { recursive: true }),
      mkdir(alphaAgent, { recursive: true }),
      mkdir(alphaXdg, { recursive: true })
    ])

    const dirs = await ompProfileSessionsDirs({
      homeDir,
      env: { XDG_DATA_HOME: xdgDir },
      platform: 'linux'
    })
    expect(dirs).toEqual([alphaXdg, alphaAgent, betaAgent])
  })

  it('returns an empty list when profiles directory is missing or legacy override is set', async () => {
    const homeDir = await makeTempDir()
    await expect(ompProfileSessionsDirs({ homeDir, env: {}, platform: 'linux' })).resolves.toEqual(
      []
    )
    await expect(
      ompProfileSessionsDirs({
        homeDir,
        env: { OMP_CODING_AGENT_DIR: join(homeDir, 'custom') },
        platform: 'linux'
      })
    ).resolves.toEqual([])
  })
})
