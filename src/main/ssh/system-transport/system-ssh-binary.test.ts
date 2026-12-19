import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { findSystemSsh } from './system-ssh-binary'
import { getControlSocketPath } from './ssh-control-socket'

const originalEnv = {
  MIO_SYSTEM_SSH_PATH: process.env.MIO_SYSTEM_SSH_PATH,
  PATH: process.env.PATH
}
const tempDirs: string[] = []

afterEach(async () => {
  if (originalEnv.MIO_SYSTEM_SSH_PATH === undefined) {
    delete process.env.MIO_SYSTEM_SSH_PATH
  } else {
    process.env.MIO_SYSTEM_SSH_PATH = originalEnv.MIO_SYSTEM_SSH_PATH
  }
  if (originalEnv.PATH === undefined) {
    delete process.env.PATH
  } else {
    process.env.PATH = originalEnv.PATH
  }
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('system-ssh-binary & ssh-control-socket', () => {
  it('returns MIO_SYSTEM_SSH_PATH directly when configured', async () => {
    process.env.MIO_SYSTEM_SSH_PATH = '/custom/bin/ssh'
    await expect(findSystemSsh()).resolves.toBe('/custom/bin/ssh')
  })

  it('finds an executable ssh binary on PATH when override is unset', async () => {
    delete process.env.MIO_SYSTEM_SSH_PATH
    const dir = await mkdtemp(join(tmpdir(), 'system-ssh-binary-test-'))
    tempDirs.push(dir)
    const exeName = process.platform === 'win32' ? 'ssh.exe' : 'ssh'
    const fakeSsh = join(dir, exeName)
    await writeFile(fakeSsh, '#!/bin/sh\nexit 0\n', 'utf8')
    if (process.platform !== 'win32') {
      await chmod(fakeSsh, 0o755)
    }
    process.env.PATH = dir

    const found = await findSystemSsh()
    expect(found).toBeTruthy()
  })

  it('resolves control socket path asynchronously without throwing', async () => {
    const result = await getControlSocketPath({
      id: 'test-target',
      label: 'test-target',
      source: 'manual',
      host: 'example.com',
      port: 22,
      username: 'alice'
    })
    if (process.platform === 'win32') {
      expect(result).toBeNull()
    } else {
      expect(result === null || typeof result === 'string').toBe(true)
    }
  })
})
