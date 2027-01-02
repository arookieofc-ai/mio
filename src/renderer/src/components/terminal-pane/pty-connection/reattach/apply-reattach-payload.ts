import {
  applyTerminalLaunchResult,
  captureTerminalLaunchContext
} from '../startup/terminal-launch-result-policy'
import { waitForTerminalReplayWritesParsed } from '../../snapshots/replay-guard'
import {
  POST_REPLAY_MODE_RESET,
  RESET_GRAPHIC_RENDITION,
  RELEASE_SYNCHRONIZED_OUTPUT
} from '../../../../../../shared/terminal/protocol/input-modes/terminal-mode-reset-profiles'
import { resolvePositiveTerminalDimensions } from '../../snapshots/terminal-snapshot-replay-paint'

import { ackPaintedColdRestore } from './painted-cold-restore-ack'
import { mainStartsPane } from '../spawn/main-starts-pane'
import {
  paintDaemonSnapshot,
  paintParkedModelSnapshot,
  paintRelayReplay
} from './paint-live-reattach'
import { createPlaceholderImageReplay } from './placeholder-image-restore'
import { fitReattachedPaneToGrid } from './reattach-grid-fit'

import type { ReattachPayloadContext } from './reattach-payload-context'
import type { ReattachPayloadSession } from './reattach-payload-session'

export function createReattachPayloadHandlers(
  session: ReattachPayloadSession,
  ctx: ReattachPayloadContext
): {
  applyReattachPayload: () => Promise<void>
  fitAfterReattachRestore: () => Promise<void>
  restoreImagesAfterPresent: () => Promise<void>
} {
  // Only park-reveal uses the prefetched main model; in-place reconnect already carries its replay.
  const modelSnapshot = ctx.revealFollowsTerminalPark ? ctx.prefetchedParkModelSnapshot : null
  const paintedSeq = ctx.connectResult?.snapshot
    ? ctx.connectResult.snapshotSeq
    : modelSnapshot?.seq
  const { restoreImagesAfterPresent: restoreScreenImages, ...replayText } =
    createPlaceholderImageReplay(session, {
      ptyId: ctx.ptyId,
      paintedSeq,
      expectedIncarnationId: ctx.connectResult?.incarnationId ?? session.remotePtyIncarnationId,
      isCurrent: ctx.isCurrentReattachPayload
    })
  let paintedLiveSource = false

  const applyReattachPayload = async (): Promise<void> => {
    if (!ctx.isCurrentReattachPayload()) {
      return
    }
    if (ctx.connectResult?.snapshot) {
      paintedLiveSource = true
      const ok = await paintDaemonSnapshot(
        session,
        ctx,
        ctx.connectResult,
        ctx.connectResult.snapshot,
        replayText
      )
      if (!ok) {
        return
      }
    } else if (modelSnapshot) {
      paintedLiveSource = true
      const ok = await paintParkedModelSnapshot(session, ctx, modelSnapshot, replayText)
      if (!ok) {
        return
      }
    } else if (ctx.connectResult?.replay) {
      paintedLiveSource = true
      const ok = await paintRelayReplay(
        session,
        ctx,
        ctx.connectResult,
        ctx.connectResult.replay,
        replayText
      )
      if (!ok) {
        return
      }
    } else if (ctx.connectResult?.coldRestore) {
      let destinationRows = session.pane.terminal.rows
      try {
        const proposedDestination = session.pane.fitAddon.proposeDimensions()
        if (
          proposedDestination &&
          Number.isFinite(proposedDestination.rows) &&
          proposedDestination.rows > 0
        ) {
          destinationRows = Math.max(destinationRows, proposedDestination.rows)
        }
      } catch {
        // The current xterm grid remains a safe lower bound for blanking.
      }
      // Why: shrinking first would promote clipped stale viewport rows into scrollback, beyond the reach of a later viewport-only clear.
      session.writeReplayData(
        `${RELEASE_SYNCHRONIZED_OUTPUT}${RESET_GRAPHIC_RENDITION}\x1b[2J\x1b[H`
      )
      await waitForTerminalReplayWritesParsed(session.pane.terminal)
      if (!ctx.isCurrentReattachPayload()) {
        return
      }
      const coldRestoreDimensions = resolvePositiveTerminalDimensions(
        ctx.connectResult.coldRestore.cols,
        ctx.connectResult.coldRestore.rows
      )
      if (
        coldRestoreDimensions &&
        (session.pane.terminal.cols !== coldRestoreDimensions.cols ||
          session.pane.terminal.rows !== coldRestoreDimensions.rows)
      ) {
        // Why: recovered ANSI cursor positions belong to the checkpoint's grid; keep this layout-only resize from reaching the fresh PTY.
        session.suppressStructuralReplayPtyResize = true
        try {
          session.pane.terminal.resize(coldRestoreDimensions.cols, coldRestoreDimensions.rows)
        } finally {
          session.suppressStructuralReplayPtyResize = false
        }
      }
      // Guard raw replay queries from auto-replying into the fresh shell (replay-guard.ts).
      session.writeReplayData(
        `${RESET_GRAPHIC_RENDITION}${ctx.connectResult.coldRestore.scrollback}`
      )
      // An existing owner permits history replay, not another saved continuation.
      let resumeUnavailable = Boolean(ctx.connectResult.agentResumeUnavailable)
      let preparedStartup =
        mainStartsPane(session) ||
        ctx.connectResult.isReattach === true ||
        ctx.connectResult.agentResumeRefused ||
        resumeUnavailable
          ? null
          : (ctx.coldRestoreStartup ?? session.buildColdRestoreAgentResumeStartup())
      if (preparedStartup && !ctx.coldRestoreStartup) {
        const rejected = applyTerminalLaunchResult(
          session,
          ctx.connectResult,
          captureTerminalLaunchContext(session, preparedStartup),
          'candidate'
        )
        if (rejected) {
          resumeUnavailable = true
          preparedStartup = null
        }
      }
      const didPrepareResume =
        ctx.connectResult.isReattach !== true &&
        session.applyColdRestoreAgentResumeStartup(preparedStartup)
      if (resumeUnavailable) {
        // Dropped resume argv starts a new session; the restored banner must not claim the old session returned.
        session.showSessionRestoredBanner('resume-unavailable')
      } else if (didPrepareResume && preparedStartup?.hasSleepingRecord) {
        session.showSessionRestoredBanner()
      }
      if (didPrepareResume) {
        session.keepResumeRecordAfterColdRestoreSpawn(preparedStartup)
      }
      // Why: cold-restore spawned a fresh shell; reset mode bytes a crashed TUI (e.g. Claude's \e[?1004h) left in scrollback that no live TUI now consumes.
      session.writeInputModeGround(POST_REPLAY_MODE_RESET)
      session.consumeRestoredViewportBlankingMarker()
      // Why: under ConPTY a taller destination fit must not pull recovered rows back into the fresh shell's viewport.
      session.writeFreshShellViewport(Math.max(destinationRows, session.pane.terminal.rows))
      ackPaintedColdRestore(session, ctx.ptyId)
      if (didPrepareResume && !ctx.coldRestoreStartup) {
        session.schedulePendingStartupCommandDelivery()
      }
    }
    if (ctx.shouldApplyStructuralPayload) {
      await waitForTerminalReplayWritesParsed(session.pane.terminal)
      if (!ctx.isCurrentReattachPayload()) {
        return
      }
      ctx.reattachPayloadApplied = true
    }
  }

  const fitAfterReattachRestore = (): Promise<void> => fitReattachedPaneToGrid(session, ctx)

  const restoreImagesAfterPresent = async (): Promise<void> => {
    if (paintedLiveSource && ctx.isCurrentReattachPayload()) {
      await restoreScreenImages()
    }
  }

  return { applyReattachPayload, fitAfterReattachRestore, restoreImagesAfterPresent }
}
