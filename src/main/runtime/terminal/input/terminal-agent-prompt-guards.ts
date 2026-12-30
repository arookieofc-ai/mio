import { AgentPromptPermissionReturnedError } from './agent-prompt-permission-hold'
import type { AgentPromptActivity } from './agent-prompt-submission-verification'
import type {
  AgentPromptExpectedBinding,
  RuntimeAgentPromptWriteOptions
} from './agent-prompt-write-options'
import { assertAgentPromptRequestActive, waitForAgentPromptPromise } from './agent-prompt-signals'
import { MioRuntimeWithResubmitHeldAgentPrompt } from './terminal-agent-prompt-resubmit'
import { detectTerminalWaitBlockedReason } from '../wait/terminal-wait-detection'
import {
  projectedComposerDraft,
  projectTerminalVisibleLines,
  restoreProjectedComposerDraft
} from '../../../daemon/emulation/terminal-screen-projection'
import { isHeldAgentPromptDraft } from '../../../../shared/agent-launch/startup/agent-prompt-injection'
import { evaluateAgentStateRules } from '../../agent-state-rules/agent-state-rules-engine'
import type { HeadlessEmulator } from '../../../daemon/emulation/headless-emulator'
import type { RuntimeVisibleTerminalState } from '../records/runtime-terminal-state-records'
import type { RuntimeTerminalWaitBlockedReason } from '../../../../shared/terminal/runtime/runtime-terminal-contracts'
import type { RuntimeTerminalPromptSubmitHold } from '../../../../shared/terminal/runtime/runtime-terminal-send-contract'

const SUBMIT_HOLD_SCREEN_RETRIES = 2

/** A dialog on a screen, read with the composer's draft put back, unless that draft is exactly the
 *  brief: its own text may read like a dialog. Any other draft may be a dialog's selected row. */
function readSubmitHoldOnScreen(
  screen: Pick<RuntimeVisibleTerminalState, 'lines' | 'draft' | 'composerDraft'>,
  briefDrafts: readonly string[]
): RuntimeTerminalWaitBlockedReason | null {
  const composerDraft = projectedComposerDraft(screen)
  const holdsBrief = briefDrafts.some((brief) => isHeldAgentPromptDraft(composerDraft, brief, 0))
  const lines = holdsBrief
    ? screen.lines
    : restoreProjectedComposerDraft(screen.lines, composerDraft)
  return detectTerminalWaitBlockedReason(lines.join('\n'))
}

/** Antigravity rules answer idle only for its empty (or placeholder) composer; any draft or spinner holds. */
function isAntigravityEmptyComposerRows(lines: readonly string[]): boolean {
  return (
    evaluateAgentStateRules('antigravity', {
      readScreenLines: () => lines,
      readText: () => '',
      readTitleStatus: () => null,
      hasOutputClock: true
    })?.state === 'idle'
  )
}

function isAntigravityProviderComposerEmpty(
  screen: Pick<
    RuntimeVisibleTerminalState,
    'lines' | 'draft' | 'composerDraft' | 'isAlternateScreen'
  > | null
): boolean {
  if (!screen || screen.isAlternateScreen || !screen.lines.some((line) => line.trim() !== '')) {
    return false
  }
  return isAntigravityEmptyComposerRows(
    restoreProjectedComposerDraft(screen.lines, projectedComposerDraft(screen))
  )
}

function isAntigravityEmulatorComposerEmpty(emulator: HeadlessEmulator): boolean {
  if (emulator.isSynchronizedOutput || emulator.isAlternateScreen) {
    return false
  }
  return isAntigravityEmptyComposerRows(projectTerminalVisibleLines(emulator).lines)
}

/** Checks a prompt write runs before it types or submits. */
export abstract class MioRuntimeWithAgentPromptWriteGuards extends MioRuntimeWithResubmitHeldAgentPrompt {
  protected assertAgentPromptExpectedBinding(
    handle: string,
    expected: AgentPromptExpectedBinding | undefined
  ): void {
    if (!expected) {
      return
    }
    const current = this.getTerminalPromptRequestBinding(handle)
    if (
      current.ptyId !== expected.ptyId ||
      current.processIncarnation !== expected.processIncarnation
    ) {
      throw new Error('terminal_handle_stale')
    }
  }

  /** Under `wait`, a pre-paste refusal is the hold's to resume rather than the caller's to see. */
  protected throwIfAgentPromptPermissionReturned(
    baseline: AgentPromptActivity,
    current: AgentPromptActivity
  ): void {
    if (this.isAgentPromptPermissionBlocked(baseline, current)) {
      throw new AgentPromptPermissionReturnedError()
    }
  }

  /** Builds the write fence for one prompt, revalidated around every awaited before-write hook. */
  protected createAgentPromptWritabilityGuard(
    handle: string,
    ptyId: string,
    generation: number,
    incarnationId: string | null | undefined,
    options: RuntimeAgentPromptWriteOptions
  ): {
    assertWritable: (signal: AbortSignal) => void
    beforeWrite: (signal: AbortSignal) => Promise<void>
  } {
    const assertWritable = (signal: AbortSignal): void => {
      assertAgentPromptRequestActive(signal)
      this.assertAgentPromptGeneration(ptyId, generation)
      this.assertLiveTerminalHandleTargetsPty(handle, ptyId)
      if (incarnationId != null && this.ptysById.get(ptyId)?.incarnationId !== incarnationId) {
        throw new Error('terminal_handle_stale')
      }
      this.assertAgentPromptExpectedBinding(handle, options.expectedBinding)
      if (this.isPtyStopRequested(ptyId)) {
        throw new Error('terminal_not_writable')
      }
    }
    const beforeWrite = async (signal: AbortSignal): Promise<void> => {
      assertWritable(signal)
      await waitForAgentPromptPromise(
        Promise.resolve().then(() => {
          assertWritable(signal)
          return options.beforeWrite?.(ptyId)
        }),
        signal
      )
      assertWritable(signal)
    }
    return { assertWritable, beforeWrite }
  }

  /** Runs the last write check before Enter. A worker brief (`withholdSubmitOnDialog`) first reads
   *  what Enter would reach, and again after that check with no await before Enter; returns what
   *  Enter would answer or submit instead, so the caller leaves the brief unsent. */
  protected async guardAgentPromptSubmit(
    handle: string,
    ptyId: string,
    options: RuntimeAgentPromptWriteOptions,
    write: {
      permissionBaseline: AgentPromptActivity
      pastedAt: number
      signal: AbortSignal
      beforeWrite: () => Promise<void>
    }
  ): Promise<{
    held: RuntimeTerminalPromptSubmitHold | null
    screen: RuntimeVisibleTerminalState | null
  }> {
    // Why only acceptQueued: its receipt carries the withheld Enter back to a caller that reports it.
    if (!options.withholdSubmitOnDialog || !options.acceptQueued || !options.requestId) {
      await write.beforeWrite()
      return { held: null, screen: null }
    }
    const prompt = options.promptForSchedule
    // The composer may show the typed lead line ahead of the pasted brief.
    const briefDrafts =
      prompt === undefined
        ? []
        : options.leadLine
          ? [prompt, `${options.leadLine} ${prompt}`]
          : [prompt]
    const { held, screen } = await waitForAgentPromptPromise(
      this.readAgentPromptSubmitHold(handle, ptyId, write.permissionBaseline, briefDrafts),
      write.signal
    )
    if (held) {
      return { held, screen }
    }
    await write.beforeWrite()
    return {
      held: this.readAgentPromptSubmitHoldNow(
        handle,
        ptyId,
        write.permissionBaseline,
        briefDrafts,
        write.pastedAt
      ),
      screen
    }
  }

  /** What an Enter after the paste would answer instead of submitting it, on the caught-up screen:
   *  a dialog or a permission prompt; null when neither, or the screen can't be read in time. */
  protected async readAgentPromptSubmitHold(
    handle: string,
    ptyId: string,
    permissionBaseline: AgentPromptActivity,
    briefDrafts: readonly string[]
  ): Promise<{
    held: RuntimeTerminalPromptSubmitHold | null
    screen: RuntimeVisibleTerminalState | null
  }> {
    let screen = await this.readCurrentTerminalWaitScreen(ptyId)
    // Null means output arrived during the read, perhaps the dialog itself: read it again.
    for (let retry = 0; screen === null && retry < SUBMIT_HOLD_SCREEN_RETRIES; retry += 1) {
      screen = await this.readCurrentTerminalWaitScreen(ptyId)
    }
    const resolvedScreen = screen ?? null
    return {
      held:
        (resolvedScreen ? readSubmitHoldOnScreen(resolvedScreen, briefDrafts) : null) ??
        this.readAgentPromptPermissionHold(handle, ptyId, permissionBaseline),
      screen: resolvedScreen
    }
  }

  /** Classifies an Antigravity worker composer before submit: `'empty'` triggers re-paste, `'stale'` requests one fresh provider screen read (#64716). */
  protected classifyAntigravityComposerBeforeSubmit(
    ptyId: string,
    options: RuntimeAgentPromptWriteOptions,
    permissionBaseline: AgentPromptActivity,
    baseline: AgentPromptActivity,
    caughtUpScreen: RuntimeVisibleTerminalState | null
  ): 'empty' | 'stale' | 'ready' {
    if (
      options.composerReady ||
      !options.withholdSubmitOnDialog ||
      !options.acceptQueued ||
      !options.requestId ||
      (this.getPaneTerminalAgent(ptyId) ?? this.getPtyAgent(ptyId)) !== 'antigravity'
    ) {
      return 'ready'
    }
    const turnStarted =
      baseline.status === 'working' ||
      baseline.workingSequence > permissionBaseline.workingSequence ||
      (baseline.explicitWorkingStartedAt ?? 0) > (permissionBaseline.explicitWorkingStartedAt ?? 0)
    if (turnStarted) {
      return 'ready'
    }
    if (this.providerSnapshotPreferredPtys.has(ptyId)) {
      if (caughtUpScreen !== null && caughtUpScreen.sequence < this.getPtyOutputSequence(ptyId)) {
        return 'stale'
      }
      return isAntigravityProviderComposerEmpty(caughtUpScreen) ? 'empty' : 'ready'
    }
    const state = this.readWholeScreenModel(ptyId)
    if (
      !state ||
      state.unrepaintedReflowGrid !== undefined ||
      state.outputSequence < this.getPtyOutputSequence(ptyId)
    ) {
      return 'ready'
    }
    return isAntigravityEmulatorComposerEmpty(state.emulator) ? 'empty' : 'ready'
  }

  /** The same check with no await before Enter, on the live grid, plus input someone else typed
   *  since the paste, which Enter would submit along with the brief. */
  protected readAgentPromptSubmitHoldNow(
    handle: string,
    ptyId: string,
    permissionBaseline: AgentPromptActivity,
    briefDrafts: readonly string[],
    pastedAt: number
  ): RuntimeTerminalPromptSubmitHold | null {
    const typedAt = this.terminalRunFacts.readLastTypedInputAt(ptyId)
    if (typedAt !== null && typedAt >= pastedAt) {
      return 'terminal-input'
    }
    const state = this.readWholeScreenModel(ptyId)
    return (
      (state
        ? readSubmitHoldOnScreen(projectTerminalVisibleLines(state.emulator), briefDrafts)
        : null) ?? this.readAgentPromptPermissionHold(handle, ptyId, permissionBaseline)
    )
  }

  private readAgentPromptPermissionHold(
    handle: string,
    ptyId: string,
    permissionBaseline: AgentPromptActivity
  ): RuntimeTerminalPromptSubmitHold | null {
    return this.isAgentPromptPermissionBlocked(
      permissionBaseline,
      this.getAgentPromptActivity(handle, ptyId)
    )
      ? 'agent-approval-prompt'
      : null
  }
}
