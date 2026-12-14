// Daemons outlive instance locks; pin their entry/runtime slots separately.
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { resolveRealPathSync } from '../../../shared/file-access/real-path-sync'
import { parseDaemonPidFile } from '../../daemon/endpoint/identity/daemon-pid-file-parse'
import {
  hasErrorCode,
  isProcessAlive
} from '../../daemon/endpoint/identity/daemon-process-inspection'
import {
  currentMiodPeerMachine,
  miodPeerPidIsJudgeableHere,
  type MiodPeerMachine
} from '../instance-lock/miod-lock-holder-locality'
import { miodDataRootIsOnLocalDisk } from '../instance-lock/miod-data-root-locality'

export type MiodSlotPeerJudge = {
  self: MiodPeerMachine
  dataRootIsOnLocalDisk: (dataRoot: string) => boolean
}

export function defaultMiodSlotPeerJudge(): MiodSlotPeerJudge {
  return { self: currentMiodPeerMachine(), dataRootIsOnLocalDisk: miodDataRootIsOnLocalDisk }
}

const DAEMON_PID_FILE = /^daemon-v\d+\.pid$/u

/** Null when live-daemon slot ownership cannot be established. */
export function liveDaemonMiodSlots(
  userDataPath: string,
  cacheRoot: string,
  isAlive: (pid: number) => boolean = isProcessAlive,
  judge: MiodSlotPeerJudge = defaultMiodSlotPeerJudge()
): string[] | null {
  const runtimeDir = join(userDataPath, 'daemon')
  let names: string[]
  try {
    names = readdirSync(runtimeDir)
  } catch (error) {
    // Only ENOENT proves absence; other errors leave slot ownership unknown.
    return hasErrorCode(error, 'ENOENT') ? [] : null
  }
  const slots: string[] = []
  let canonicalRoot: string | undefined
  for (const name of names.filter((candidate) => DAEMON_PID_FILE.test(candidate))) {
    let record
    try {
      record = parseDaemonPidFile(readFileSync(join(runtimeDir, name), 'utf8'))
    } catch {
      return null
    }
    if (!record || !Number.isInteger(record.pid) || record.pid <= 0) {
      // Torn/incomplete records cannot prove that their process is gone.
      return null
    }
    // Shared-home records from another machine/boot remain unverifiable; keep their slots.
    const judgeable = miodPeerPidIsJudgeableHere(
      { bootId: record.bootId ?? undefined },
      judge.self,
      () => judge.dataRootIsOnLocalDisk(userDataPath)
    )
    if (judgeable && !isAlive(record.pid)) {
      continue
    }
    for (const path of [record.entryPath, record.spawnerExecPath]) {
      if (!path) {
        continue
      }
      let slot = slotContaining(cacheRoot, path)
      if (!slot) {
        canonicalRoot ??= canonicalPathSync(cacheRoot)
        slot = slotContaining(canonicalRoot, canonicalPathSync(path))
      }
      if (slot) {
        slots.push(slot)
      }
    }
  }
  return slots
}

/** Resolves links via the nearest existing ancestor so another spelling of the root still contains the slot. */
function canonicalPathSync(path: string): string {
  const absolute = resolve(path)
  let existing = absolute
  for (;;) {
    const real = resolveRealPathSync(existing)
    if (real) {
      return join(real, relative(existing, absolute))
    }
    const parent = dirname(existing)
    if (parent === existing) {
      return absolute
    }
    existing = parent
  }
}

function slotContaining(cacheRoot: string, path: string): string | null {
  const rel = relative(cacheRoot, path)
  const [target, slot] = rel.split(sep)
  return rel && !isAbsolute(rel) && target !== '..' && target && slot ? slot : null
}
