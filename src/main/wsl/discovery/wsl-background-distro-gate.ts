import { listRunningWslDistrosAsync } from './distro-catalog'
import { resolveWslDefaultDistro } from './wsl-default-distro'
import { outsideWslUserAct } from './wsl-user-act-scope'
import {
  onConfirmedRunningWslDistros,
  onRunningWslDistrosStopped,
  peekConfirmedRunningWslDistros,
  peekConfirmedRunningWslDistrosObservation
} from './wsl-running-distro-cache'
import {
  confirmedWslRunningFloor,
  recordWslDistroMayHaveStopped,
  recordWslDistroWoken,
  recordWslRunningListObserved,
  settledWslRunningFloor,
  sleepUntilPerformanceTime,
  wslDistroMayHaveStoppedAt,
  wslDistroWakeActStartedAt,
  wslDistroWokenAt,
  WSL_STOP_CONFIRM_MAX_WAIT_MS,
  WSL_STOP_SETTLE_MS
} from './wsl-distro-stop-window'

export {
  WSL_STOP_CONFIRM_MAX_WAIT_MS,
  WSL_STOP_CONFIRM_MS,
  WSL_STOP_SETTLE_MS
} from './wsl-distro-stop-window'

// Background work must not boot stopped distros: old WSL idle-stop can erase VM-wide WSLInterop (microsoft/WSL#13885).

type DeferredTask = () => unknown

const deferredTasksByDistro = new Map<string, Map<string, DeferredTask>>()
let unsubscribeObservations: (() => void) | null = null
let unsubscribeStops: (() => void) | null = null
let unsubscribeObserved: (() => void) | null = null

function distroKey(distro: string): string {
  return distro.trim().toLowerCase()
}

/** Require a fresh running-list result; last-known-good fallback could boot a distro that has since stopped. */
export async function listConfirmedRunningWslDistros(
  options: { startedAfter?: number } = {}
): Promise<string[]> {
  return listRunningWslDistrosAsync({ requireConfirmed: true, ...options }).catch(() => [])
}

export type WslRunningDistrosRead =
  | { status: 'confirmed'; distros: string[] }
  | { status: 'unavailable' }

/** Preserve probe failure separately from a confirmed stopped distro. `startedAfter`: see resolveRunningWslDistros. */
export async function readConfirmedRunningWslDistros(
  options: { startedAfter?: number; bypassFailureBackoff?: boolean } = {}
): Promise<WslRunningDistrosRead> {
  try {
    return {
      status: 'confirmed',
      distros: await listRunningWslDistrosAsync({ requireConfirmed: true, ...options })
    }
  } catch {
    return { status: 'unavailable' }
  }
}

export type WslDistroGateNote = {
  kind: 'stopped' | 'woken'
  distro: string
  /** A confirmed running list already omitted the distro, so its stop is proven. */
  seen?: boolean
}
const noteListeners = new Set<(note: WslDistroGateNote) => void>()

function ensureStopSubscription(): void {
  unsubscribeObserved ??= onConfirmedRunningWslDistros(recordWslRunningListObserved)
  unsubscribeStops ??= onRunningWslDistrosStopped((stopped) => {
    for (const candidate of stopped) {
      recordWslDistroMayHaveStopped(candidate, true)
      notifyGateNoteListeners({ kind: 'stopped', distro: candidate, seen: true })
    }
  })
}

/** Stop and wake notes, for a utility process (the session scanner) whose own gate never hears them. */
export function onWslDistroGateNote(listener: (note: WslDistroGateNote) => void): () => void {
  ensureStopSubscription()
  noteListeners.add(listener)
  return () => noteListeners.delete(listener)
}

// A user act's onSettled notes its wake while the act still holds; listeners are background work.
function notifyGateNoteListeners(note: WslDistroGateNote): void {
  outsideWslUserAct(() => {
    for (const listener of noteListeners) {
      listener(note)
    }
  })
}

/** A link into the distro died, or a read saw it stop: later running reads must start after it settles. */
export function noteWslDistroMayHaveStopped(
  distro: string,
  options: { seen?: boolean } = {}
): void {
  recordWslDistroMayHaveStopped(distro, options.seen === true)
  notifyGateNoteListeners({
    kind: 'stopped',
    distro,
    ...(options.seen === true ? { seen: true } : {})
  })
}

/**
 * A user act just touched the distro, which starts it: an older 'stopped' read no longer answers.
 * `actStartedAt`, for an act that succeeded: one begun after a stop also proves the distro started.
 */
export function noteWslDistroWoken(distro: string, actStartedAt?: number): void {
  recordWslDistroWoken(distro, actStartedAt)
  notifyGateNoteListeners({ kind: 'woken', distro })
}

/** A wsl.exe launch starts its distro: if the last read said stopped, that read no longer answers. */
export function noteWslDistroLaunched(distro: string): void {
  const running = peekConfirmedRunningWslDistros()
  if (running && !running.some((candidate) => distroKey(candidate) === distroKey(distro))) {
    noteWslDistroWoken(distro)
  }
}

/** Whether a user act or launch woke `distro` at or after `since` (performance.now()). */
export function wasWslDistroWokenSince(distro: string, since: number): boolean {
  return wslDistroWokenAt(distro) >= since
}

/** Whether a link into `distro` died, or a read saw it stop, at or after `since`. */
export function wasWslDistroMayHaveStoppedSince(distro: string, since: number): boolean {
  return wslDistroMayHaveStoppedAt(distro) >= since
}

/** Whether a succeeded user act begun at or after `since` woke `distro`: it started the distro. */
export function wasWslDistroStartedByActSince(distro: string, since: number): boolean {
  return wslDistroWakeActStartedAt(distro) >= since
}

/**
 * The earliest start a running read may have: after `startedAfter` (a performance.now() time, at
 * most one settle window ahead) and any stop's settle window. Waits until that moment has passed,
 * so a probe started on return qualifies.
 */
export async function settledWslRunningReadAnchor(
  distro: string,
  startedAfter: number | undefined
): Promise<number | undefined> {
  ensureStopSubscription()
  const floor = settledWslRunningFloor(distro)
  // Further ahead than a settle window is the wrong clock (say, Date.now()) and would never be reached.
  const requested =
    startedAfter === undefined
      ? undefined
      : Math.min(startedAfter, performance.now() + WSL_STOP_SETTLE_MS)
  const anchor = floor === -Infinity ? requested : Math.max(requested ?? -Infinity, floor)
  await sleepUntilPerformanceTime(anchor ?? -Infinity)
  return anchor
}

/**
 * A read from `anchor` named `distro`: if `distro` may still be stopping (WSL_STOP_CONFIRM_MS),
 * waits out that window and returns the start a re-read must have to prove it runs; else undefined.
 * 'capped' when the window ends past `waitUntil`: stops keep coming, so the distro isn't proven up.
 */
async function confirmWslRunningReadAnchor(
  distro: string,
  anchor: number | undefined,
  waitUntil = Infinity
): Promise<number | undefined | 'capped'> {
  const floor = confirmedWslRunningFloor(distro)
  if (floor <= (anchor ?? -Infinity)) {
    return undefined
  }
  if (floor > waitUntil) {
    return 'capped'
  }
  await sleepUntilPerformanceTime(floor)
  return floor
}

function namesDistro(read: WslRunningDistrosRead, distro: string): boolean {
  return (
    read.status === 'confirmed' &&
    read.distros.some((candidate) => distroKey(candidate) === distroKey(distro))
  )
}

/**
 * One running read for `distro`: a list naming it inside a stop's confirm window is read again past
 * it, and again past a later stop noted while it waited, for at most WSL_STOP_CONFIRM_MAX_WAIT_MS.
 * Past that cap it answers unavailable: background work skips the distro, and nothing calls it stopped.
 */
async function readConfirmingRunning(
  distro: string,
  startedAfter: number | undefined,
  read: (startedAfter: number | undefined) => Promise<WslRunningDistrosRead>
): Promise<WslRunningDistrosRead> {
  let anchor = await settledWslRunningReadAnchor(distro, startedAfter)
  let running = await read(anchor)
  const waitUntil = performance.now() + WSL_STOP_CONFIRM_MAX_WAIT_MS
  while (namesDistro(running, distro)) {
    const confirmAnchor = await confirmWslRunningReadAnchor(distro, anchor, waitUntil)
    if (confirmAnchor === 'capped') {
      return { status: 'unavailable' }
    }
    if (confirmAnchor === undefined) {
      break
    }
    anchor = confirmAnchor
    running = await read(anchor)
  }
  return running
}

/**
 * Without probing: the last confirmed list names `distro` and was probed after any stop settled.
 * `maxAgeMs` also bounds the list's age, for stops nothing reports (e.g. WSL's own idle stop).
 */
export function wasWslDistroLastSeenRunningSettled(
  distro: string,
  options: { maxAgeMs?: number } = {}
): boolean {
  const observation = peekConfirmedRunningWslDistrosObservation()
  return (
    observation !== null &&
    observation.probeStartedAt >= confirmedWslRunningFloor(distro) &&
    (options.maxAgeMs === undefined ||
      performance.now() - observation.probeStartedAt <= options.maxAgeMs) &&
    observation.distros.some((candidate) => distroKey(candidate) === distroKey(distro))
  )
}

/** A confirmed list from a probe started after `startedAfter` and after `distro`'s stop settled. */
export async function readSettledConfirmedRunningWslDistros(
  distro: string,
  startedAfter?: number
): Promise<WslRunningDistrosRead> {
  return readConfirmingRunning(distro, startedAfter, (anchor) =>
    readConfirmedRunningWslDistros({ startedAfter: anchor })
  )
}

export type WslDistroRunningState = 'running' | 'stopped' | 'unverifiable'

/** A failed read is 'unverifiable', never a stop; `retryUnverifiable` re-reads once past the failure backoff. */
export async function readWslDistroRunningState(
  distro: string,
  options: { startedAfter?: number; retryUnverifiable?: boolean } = {}
): Promise<WslDistroRunningState> {
  const read = await readConfirmingRunning(distro, options.startedAfter, async (startedAfter) => {
    const first = await readConfirmedRunningWslDistros({ startedAfter })
    return first.status === 'unavailable' && options.retryUnverifiable
      ? readConfirmedRunningWslDistros({ startedAfter, bypassFailureBackoff: true })
      : first
  })
  if (read.status === 'unavailable') {
    return 'unverifiable'
  }
  return namesDistro(read, distro) ? 'running' : 'stopped'
}

/** `startedAfter`: only a running-list read started after it counts, e.g. after a link died. */
export async function isWslDistroRunning(
  distro: string,
  options: { startedAfter?: number } = {}
): Promise<boolean> {
  return (await readWslDistroRunningState(distro, options)) === 'running'
}

/** Missing distro selects the default, matching wsl.exe and the exec gate; an unnamed default fails closed. */
export async function isWslDistroRunningForBackgroundWork(
  distro: string | null | undefined
): Promise<boolean> {
  if (process.platform !== 'win32') {
    return false
  }
  const target = distro?.trim() || (await resolveWslDefaultDistro())
  return typeof target === 'string' && target ? isWslDistroRunning(target) : false
}

/** In-memory deferred work is keyed per distro; callers must rediscover it after restart. Returns a cancel. */
export function deferUntilWslDistroRunning(
  distro: string,
  key: string,
  task: DeferredTask
): () => void {
  const keyForDistro = distroKey(distro)
  if (!keyForDistro) {
    return () => {}
  }
  // A probe started inside a user act must not hand its boot allowance to the drain it causes.
  // A list probed while a distro was still stopping names it too: only a settled one may drain it.
  unsubscribeObservations ??= onConfirmedRunningWslDistros((distros, probeStartedAt) => {
    const settled = distros.filter((distro) => probeStartedAt >= confirmedWslRunningFloor(distro))
    for (const distro of distros) {
      if (!settled.includes(distro)) {
        probeAfterStopSettles(distro)
      }
    }
    outsideWslUserAct(() => noteWslDistrosRunning(settled))
  })
  let tasks = deferredTasksByDistro.get(keyForDistro)
  if (!tasks) {
    tasks = new Map()
    deferredTasksByDistro.set(keyForDistro, tasks)
  }
  tasks.set(key, task)
  return () => {
    const current = deferredTasksByDistro.get(keyForDistro)
    if (current?.get(key) === task) {
      current.delete(key)
    }
  }
}

/** Whether any distro has deferred work under one of these key prefixes; spawns nothing. */
export function hasWslDistroWorkDeferred(keyPrefixes: readonly string[]): boolean {
  return [...deferredTasksByDistro.values()].some((tasks) =>
    [...tasks.keys()].some((key) => keyPrefixes.some((prefix) => key.startsWith(prefix)))
  )
}

const settleProbes = new Map<string, ReturnType<typeof setTimeout>>()

/** Deferred work a mid-stop list skipped should not wait on an unrelated probe: list once more past the settle. */
function probeAfterStopSettles(distro: string): void {
  const key = distroKey(distro)
  if (!deferredTasksByDistro.get(key)?.size || settleProbes.has(key)) {
    return
  }
  const floor = confirmedWslRunningFloor(distro)
  const timer = setTimeout(
    () => {
      settleProbes.delete(key)
      void readConfirmedRunningWslDistros({ startedAfter: floor })
    },
    Math.max(Math.ceil(floor - performance.now()), 0) + 1
  )
  timer.unref?.()
  settleProbes.set(key, timer)
}

/** Runs work deferred for these distros; callers must know they are running now. */
export function noteWslDistrosRunning(distros: readonly string[]): void {
  for (const distro of distros) {
    const keyForDistro = distroKey(distro)
    const tasks = deferredTasksByDistro.get(keyForDistro)
    if (!tasks) {
      continue
    }
    deferredTasksByDistro.delete(keyForDistro)
    for (const task of tasks.values()) {
      try {
        // A drain inside a user act must not hand its boot allowance to deferred work.
        void Promise.resolve(outsideWslUserAct(task)).catch(logDeferredTaskFailure)
      } catch (error) {
        logDeferredTaskFailure(error)
      }
    }
  }
}

function logDeferredTaskFailure(error: unknown): void {
  console.warn(
    '[wsl] deferred background work failed:',
    error instanceof Error ? error.message : String(error)
  )
}
