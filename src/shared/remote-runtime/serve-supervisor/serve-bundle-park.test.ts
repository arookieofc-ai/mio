import { mkdtemp, mkdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ackFileName,
  acksDir,
  bundleCoordinationDir,
  bundleInfoPlistPath,
  formatBundleIdentity,
  MIOD_BROWSER_PARK_LABEL,
  parkRecordPath,
  supervisorsDir,
  type ServeParkRecord
} from './serve-bundle-coordination'
import { openServeBundlePark } from './serve-bundle-park'

const tempDirs: string[] = []

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('openServeBundlePark', () => {
  it('returns null outside macOS or without a supervised launchd label', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'serve-park-'))
    tempDirs.push(dir)
    const executable = join(dir, 'Mio.app', 'Contents', 'MacOS', 'Mio')
    await mkdir(dirname(executable), { recursive: true })

    expect(
      await openServeBundlePark({
        executable,
        label: MIOD_BROWSER_PARK_LABEL,
        platform: 'linux',
        userDataRoot: dir
      })
    ).toBeNull()

    expect(
      await openServeBundlePark({
        executable,
        label: 'com.example.other',
        platform: 'darwin',
        userDataRoot: dir
      })
    ).toBeNull()
  })

  it('heartbeats, detects pending parks and holds, acknowledges, and unregisters asynchronously', async () => {
    const root = await mkdtemp(join(tmpdir(), 'serve-park-'))
    tempDirs.push(root)
    const bundle = join(root, 'Mio.app')
    const executable = join(bundle, 'Contents', 'MacOS', 'Mio')
    const infoPlist = bundleInfoPlistPath(bundle)
    await mkdir(dirname(executable), { recursive: true })
    await writeFile(infoPlist, '<plist/>', 'utf8')

    let now = 1_000
    const park = await openServeBundlePark({
      executable,
      label: MIOD_BROWSER_PARK_LABEL,
      platform: 'darwin',
      userDataRoot: root,
      now: () => now
    })
    expect(park).not.toBeNull()

    const realBundle = await realpath(bundle)
    const coordDir = bundleCoordinationDir(realBundle, root)
    const regPath = join(supervisorsDir(coordDir), `${process.pid}.json`)

    await park!.heartbeat(4242)
    const reg = JSON.parse(await readFile(regPath, 'utf8'))
    expect(reg).toMatchObject({
      pid: process.pid,
      childPid: 4242,
      heartbeatAt: 1_000,
      label: MIOD_BROWSER_PARK_LABEL
    })

    expect(await park!.pendingPark()).toBeNull()
    expect(await park!.holds()).toBe(false)

    const bundleBefore = formatBundleIdentity(await stat(infoPlist))
    const record: ServeParkRecord = {
      schemaVersion: 1,
      attemptId: 'attempt-1',
      installerPid: process.pid,
      phase: 'park',
      createdAt: 1_000,
      parkDeadlineAt: 60_000,
      commitDeadlineAt: null,
      bundleBefore,
      supervisorPids: [process.pid]
    }
    await writeFile(parkRecordPath(coordDir), JSON.stringify(record), 'utf8')

    now = 2_000
    expect(await park!.pendingPark()).toEqual({ attemptId: 'attempt-1' })
    expect(await park!.holds()).toBe(true)

    await park!.ack('attempt-1')
    const ackJson = JSON.parse(
      await readFile(join(acksDir(coordDir), ackFileName('attempt-1', process.pid)), 'utf8')
    )
    expect(ackJson).toEqual({ pid: process.pid, at: 2_000 })

    await park!.unregister()
    await expect(stat(regPath)).rejects.toThrow()
  })
})
