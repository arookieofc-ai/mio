/** Drop hidden renderer delivery after model ingestion. A visible attach restores a snapshot. */
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { HIDDEN_OUTPUT_ACTIVITY_NOTICE_INTERVAL_MS } from '../../../../shared/terminal/replay/pty-model-restore-marker'
import { _resetPtyEscapeBoundaryForTest, clearPtyEscapeBoundary } from './pty-escape-boundary'
import { visibleRendererPtys, visibleRendererPtySince } from './visibility-state'

export type HiddenPtyDeliveryGateSettings = Pick<
  GlobalSettings,
  'terminalMainSideEffectAuthority' | 'terminalHiddenDeliveryGate'
>

const hiddenRendererPtys = new Set<string>()
// A reveal may reach no handler. Keep its episode until teardown or a new drop after reveal.
const droppedSinceHiddenPtys = new Map<
  string,
  { state: 'unrevealed' | 'awaiting-paint'; episode: number }
>()
let nextHiddenDropEpisode = 1
// Runtime spawns have no view to re-mark them after reload; retain their mark until visible mount or teardown.
const runtimeOwnedHiddenRendererPtys = new Set<string>()
// Hidden bytes never reach the renderer, so its agent-exit watch learns about output only from this throttled notice.
const lastHiddenOutputActivityNoticeAt = new Map<string, number>()

let droppedHiddenDeliveryChars = 0
let droppedHiddenDeliveryChunks = 0

export function isHiddenPtyDeliveryGateEnabled(
  settings: HiddenPtyDeliveryGateSettings | null | undefined
): boolean {
  return (
    settings?.terminalMainSideEffectAuthority !== false &&
    settings?.terminalHiddenDeliveryGate !== false
  )
}

/** Re-marking must preserve drop memory across hidden remounts and renderer reloads. */
export function markHiddenRendererPty(id: string): void {
  hiddenRendererPtys.add(id)
}

/** Reveal reads the latch without retiring it: the marker may reach no handler. */
export function unmarkHiddenRendererPty(id: string): {
  droppedWhileHidden: boolean
  hiddenDropEpisode?: number
} {
  // A revealed pane replays what it missed without answering it, like a layout reveal.
  if (hiddenRendererPtys.delete(id) && visibleRendererPtys.has(id)) {
    visibleRendererPtySince.set(id, performance.now())
  }
  lastHiddenOutputActivityNoticeAt.delete(id)
  runtimeOwnedHiddenRendererPtys.delete(id)
  const latch = droppedSinceHiddenPtys.get(id)
  if (!latch) {
    return { droppedWhileHidden: false }
  }
  latch.state = 'awaiting-paint'
  return { droppedWhileHidden: true, hiddenDropEpisode: latch.episode }
}

export function isHiddenRendererPty(id: string): boolean {
  return hiddenRendererPtys.has(id)
}

export function markRuntimeOwnedHiddenRendererPty(id: string): void {
  hiddenRendererPtys.add(id)
  runtimeOwnedHiddenRendererPtys.add(id)
}

export function isRuntimeOwnedHiddenRendererPty(id: string): boolean {
  return runtimeOwnedHiddenRendererPtys.has(id)
}

/** Include hidden PTYs in diagnostics even when all bytes were dropped before send accounting. */
export function getHiddenRendererPtyIds(): string[] {
  return [...hiddenRendererPtys]
}

export function shouldDropHiddenRendererPtyData(
  id: string,
  settings: HiddenPtyDeliveryGateSettings | null | undefined
): boolean {
  return isHiddenPtyDeliveryGateEnabled(settings) && hiddenRendererPtys.has(id)
}

/** Request a restore marker on the first drop after retirement or reveal. */
export function recordHiddenRendererPtyDataDrop(
  id: string,
  chars: number,
  printed = chars > 0
): {
  shouldEmitRestoreMarker: boolean
  hiddenDropEpisode: number
  shouldEmitActivityNotice: boolean
} {
  droppedHiddenDeliveryChars += chars
  droppedHiddenDeliveryChunks += 1
  const now = Date.now()
  const lastNoticeAt = lastHiddenOutputActivityNoticeAt.get(id)
  // Leading edge: the first output after a quiet spell is reported at once.
  const shouldEmitActivityNotice =
    printed &&
    (lastNoticeAt === undefined || now - lastNoticeAt >= HIDDEN_OUTPUT_ACTIVITY_NOTICE_INTERVAL_MS)
  if (shouldEmitActivityNotice) {
    lastHiddenOutputActivityNoticeAt.set(id, now)
  }
  const latch = droppedSinceHiddenPtys.get(id)
  if (latch?.state === 'unrevealed') {
    return {
      shouldEmitRestoreMarker: false,
      hiddenDropEpisode: latch.episode,
      shouldEmitActivityNotice
    }
  }
  const episode = nextHiddenDropEpisode++
  droppedSinceHiddenPtys.set(id, { state: 'unrevealed', episode })
  return { shouldEmitRestoreMarker: true, hiddenDropEpisode: episode, shouldEmitActivityNotice }
}

/** Records a dropped pending entry; a byte-cap sentinel carries no data yet stands for output the PTY printed. */
export function recordHiddenPendingPtyDataDrop(
  id: string,
  pending: { data: string; droppedOutput?: true }
): ReturnType<typeof recordHiddenRendererPtyDataDrop> {
  const chars = pending.data.length
  return recordHiddenRendererPtyDataDrop(id, chars, chars > 0 || pending.droppedOutput === true)
}

/** Reload clears renderer-owned marks; runtime marks and unrestored drop episodes must survive. */
export function resetRendererScopedHiddenPtyDeliveryState(): void {
  hiddenRendererPtys.clear()
  lastHiddenOutputActivityNoticeAt.clear()
  for (const id of runtimeOwnedHiddenRendererPtys) {
    hiddenRendererPtys.add(id)
  }
}

export function clearHiddenRendererPtyDeliveryState(id: string): void {
  hiddenRendererPtys.delete(id)
  lastHiddenOutputActivityNoticeAt.delete(id)
  runtimeOwnedHiddenRendererPtys.delete(id)
  droppedSinceHiddenPtys.delete(id)
  clearPtyEscapeBoundary(id)
}

export type HiddenRendererPtyDeliveryDebug = {
  hiddenDeliveryGatedPtyCount: number
  deliveryInterestPtyCount: number
  hiddenDeliveryDroppedChars: number
  hiddenDeliveryDroppedChunks: number
}

export function getHiddenRendererPtyDeliveryDebug(): HiddenRendererPtyDeliveryDebug {
  return {
    hiddenDeliveryGatedPtyCount: hiddenRendererPtys.size,
    deliveryInterestPtyCount: 0,
    hiddenDeliveryDroppedChars: droppedHiddenDeliveryChars,
    hiddenDeliveryDroppedChunks: droppedHiddenDeliveryChunks
  }
}

function resetHiddenRendererPtyDeliveryDebugCounters(): void {
  droppedHiddenDeliveryChars = 0
  droppedHiddenDeliveryChunks = 0
}

export function _resetHiddenRendererPtyDeliveryGateForTest(): void {
  hiddenRendererPtys.clear()
  runtimeOwnedHiddenRendererPtys.clear()
  droppedSinceHiddenPtys.clear()
  _resetPtyEscapeBoundaryForTest()
  resetHiddenRendererPtyDeliveryDebugCounters()
}
