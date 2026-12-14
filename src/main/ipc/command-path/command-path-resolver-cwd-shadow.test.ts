import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { findCommandsOnLocalPath, resolveCommandOnLocalPath } from './command-path-resolver'

let root = ''
let repoCwd = ''
let binDir = ''

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'cmd-resolver-shadow-'))
  repoCwd = path.join(root, 'repo-cwd')
  binDir = path.join(root, 'bin')
  await Promise.all([mkdir(repoCwd, { recursive: true }), mkdir(binDir, { recursive: true })])
  await Promise.all([
    writeFile(path.join(repoCwd, 'tool.cmd'), '@echo off\r\n'),
    writeFile(path.join(repoCwd, 'planted.cmd'), '@echo off\r\n'),
    writeFile(path.join(binDir, 'tool.cmd'), '@echo off\r\n')
  ])
})

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

it('never resolves bare Windows commands from cwd ahead of or outside PATH', async () => {
  const options = {
    platform: 'win32' as const,
    cwd: repoCwd,
    env: { PATH: binDir, PATHEXT: '.EXE;.cmd' }
  }

  await expect(resolveCommandOnLocalPath('tool', options)).resolves.toBe(
    path.join(binDir, 'tool.cmd')
  )
  await expect(resolveCommandOnLocalPath('planted', options)).resolves.toBeNull()
  await expect(findCommandsOnLocalPath(['planted'], options)).resolves.toEqual(new Set())
})
