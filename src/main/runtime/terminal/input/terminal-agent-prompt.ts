import {
  agentPromptObservationSignal,
  assertAgentPromptRequestActive,
  createAgentPromptSignals
} from './agent-prompt-signals'
import { deliverPastedAgentPromptSubmit } from './agent-prompt-submit-delivery'
import { assertTerminalInputAdmitted } from './terminal-input-admission'
import { isShellInFront } from './terminal-command-paint-record'
import type { RuntimeAgentPromptWriteOptions } from './agent-prompt-write-options'
import type {
  RuntimeTerminalPromptDelivery,
  RuntimeTerminalPromptSubmit,
  RuntimeTerminalPromptSubmitHold,
  RuntimeTerminalSend
} from '../../../../shared/terminal/runtime/runtime-terminal-send-contract'

import {
  AGENT_PROMPT_SUBMIT,
  agentPromptSubmitJoinsPasteFrame,
  getAgentPromptHeldSubmitBudgetMs,
  getTerminalPasteIngestMs
} from '../../../../shared/agent-launch/startup/agent-prompt-injection'

import {
  type AgentPromptActivity,
  type AgentPromptWaitTextCache,
  isTerminalSendSettlementAgent,
  resolveAgentPromptEffectTimeoutMs,
  verifyAgentPromptSubmission
} from './agent-prompt-submission-verification'
import { MioRuntimeWithAgentPromptWriteGuards } from './terminal-agent-prompt-guards'
import type { MioRuntimeWithCreateAgentPromptRenderGate } from './terminal-agent-prompt-render'

export abstract class MioRuntimeWithWriteTerminalAgentPrompt extends MioRuntimeWithAgentPromptWriteGuards {
  protected abstract createAgentPromptRenderGate(
    ...args: Parameters<MioRuntimeWithCreateAgentPromptRenderGate['createAgentPromptRenderGate']>
  ): ReturnType<MioRuntimeWithCreateAgentPromptRenderGate['createAgentPromptRenderGate']>

  protected async writeTerminalAgentPrompt(
    handle: string,
    ptyId: string,
    generation: number,
    pastePayload: string,
    options: RuntimeAgentPromptWriteOptions
  ): Promise<{ submits: number; bytesWritten: number; prompt?: RuntimeTerminalPromptDelivery }> {
    const observationSignal = agentPromptObservationSignal(options)
    assertAgentPromptRequestActive(observationSignal)
    this.assertAgentPromptGeneration(ptyId, generation)
    const permissionBaseline = this.getAgentPromptActivity(handle, ptyId)
    if (options.onPermission === 'wait') {
      this.throwIfAgentPromptPermissionReturned(permissionBaseline, permissionBaseline)
    }
    this.assertAgentPromptPermissionSafe(permissionBaseline, permissionBaseline)
    const writeHostPlatform = this.getPtyWriteHostPlatform(ptyId)
    const pty = this.ptysById.get(ptyId)
    // OMP needs paste and submit in one write; the foreground consumer wins, with launchAgent only a startup fallback.
    const submitWithPaste = agentPromptSubmitJoinsPasteFrame(
      pty?.foregroundAgent ?? pty?.launchAgent
    )
    const pasteByteLength = Buffer.byteLength(pastePayload, 'utf8')
    const pasteIngestMs = getTerminalPasteIngestMs(writeHostPlatform, pasteByteLength)
    const waitTextCache: AgentPromptWaitTextCache = {}
    const preSubmitBaseline = submitWithPaste
      ? this.getAgentPromptActivity(handle, ptyId, waitTextCache)
      : undefined
    const incarnationId = pty?.incarnationId
    const lifecycleSignal = this.getPtyLifecycleSignal(ptyId)
    const { deliverySignal, admissionSignal } = createAgentPromptSignals(
      observationSignal,
      options.signal,
      lifecycleSignal
    )
    const { assertWritable, beforeWrite } = this.createAgentPromptWritabilityGuard(
      handle,
      ptyId,
      generation,
      incarnationId,
      options
    )
    let baseline!: AgentPromptActivity
    let pastedAt = 0
    let pasteWrites = 0
    let enteredAt = 0
    let renderWait: RuntimeTerminalPromptSubmit['renderWait']
    let withheldFor: RuntimeTerminalPromptSubmitHold | null = null
    let renderGate: ReturnType<
      MioRuntimeWithCreateAgentPromptRenderGate['createAgentPromptRenderGate']
    > = null
    const createArmedRenderGate = (): typeof renderGate => {
      renderGate?.dispose()
      // A ready Claude composer never settles this gate, adding its full 8s cap; desktop paste submits in about 2s.
      const next = options.composerReady
        ? null
        : this.createAgentPromptRenderGate(ptyId, pasteIngestMs, options.promptForSchedule)
      next?.arm()
      return next
    }
    try {
      await beforeWrite(admissionSignal)
      assertWritable(admissionSignal)
      if (options.onPermission === 'wait') {
        this.throwIfAgentPromptPermissionReturned(
          permissionBaseline,
          this.getAgentPromptActivity(handle, ptyId)
        )
      }
      this.assertAgentPromptPermissionSafe(
        permissionBaseline,
        this.getAgentPromptActivity(handle, ptyId)
      )
      // Claude can lose the start of a large bracketed paste split across writes; send the whole frame together.
      renderGate = createArmedRenderGate()
      const initialWrite = submitWithPaste ? pastePayload + AGENT_PROMPT_SUBMIT : pastePayload
      assertTerminalInputAdmitted(this, ptyId, options.inputSource)
      if (!this.ptyController?.write(ptyId, initialWrite, options.inputKind)) {
        throw new Error('terminal_not_writable')
      }
      pastedAt = Date.now()
      pasteWrites = 1
      if (submitWithPaste) {
        enteredAt = pastedAt
        options.onSubmitWritten?.()
        assertWritable(deliverySignal)
        baseline = preSubmitBaseline ?? this.getAgentPromptActivity(handle, ptyId, waitTextCache)
      } else {
        const lastWrite = (): Promise<void> =>
          beforeWrite(deliverySignal).catch((error: unknown) => {
            throw options.suffixFailureError ? new Error(options.suffixFailureError) : error
          })
        ;({ baseline, pastedAt, pasteWrites, enteredAt, renderWait, withheldFor } =
          await deliverPastedAgentPromptSubmit({
            initialPastedAt: pastedAt,
            renderGate,
            composerReady: options.composerReady,
            pasteIngestMs,
            pasteByteLength,
            prompt: options.promptForSchedule,
            writeHostPlatform,
            signal: deliverySignal,
            suffixFailureError: options.suffixFailureError,
            readAgent: () => this.getPtyAgent(ptyId),
            readLaunchWatch: () =>
              this.launchComposerReadyByPtyId.get(ptyId) ?? Promise.resolve(true),
            guardSubmit: (currentPastedAt) =>
              this.guardAgentPromptSubmit(handle, ptyId, options, {
                permissionBaseline,
                pastedAt: currentPastedAt,
                signal: deliverySignal,
                beforeWrite: lastWrite
              }),
            assertWritable: () => assertWritable(deliverySignal),
            readActivity: () => this.getAgentPromptActivity(handle, ptyId, waitTextCache),
            assertSubmitSafe: (current) =>
              this.assertAgentPromptPermissionSafe(permissionBaseline, current),
            classifyAntigravityComposer: (current, screen) =>
              this.classifyAntigravityComposerBeforeSubmit(
                ptyId,
                options,
                permissionBaseline,
                current,
                screen
              ),
            rearmRenderGate: () => {
              renderGate = createArmedRenderGate()
              return renderGate
            },
            writePaste: () => {
              assertTerminalInputAdmitted(this, ptyId, options.inputSource)
              return Boolean(this.ptyController?.write(ptyId, pastePayload, options.inputKind))
            },
            writeSubmit: (bytes) =>
              Boolean(this.ptyController?.write(ptyId, bytes, options.inputKind)),
            onSubmitWritten: options.onSubmitWritten
          }))
      }
    } catch (error) {
      this.assertAgentPromptGeneration(ptyId, generation)
      throw error
    } finally {
      renderGate?.dispose()
    }
    const submits = withheldFor
      ? 0
      : submitWithPaste
        ? 1
        : 1 +
          (await this.resubmitHeldAgentPromptForSend(
            ptyId,
            generation,
            {
              ...options,
              signal: admissionSignal,
              beforeWrite: () => beforeWrite(admissionSignal)
            },
            {
              baseline,
              readActivity: () => this.getAgentPromptActivity(handle, ptyId, waitTextCache),
              prompt: options.promptForSchedule,
              heldBudgetMs: getAgentPromptHeldSubmitBudgetMs(
                writeHostPlatform,
                this.getPtyAgent(ptyId),
                pastePayload
              )
            }
          ))
    const bytesWritten = pasteByteLength * pasteWrites + submits
    const effectTimeoutMs = resolveAgentPromptEffectTimeoutMs(this.getPtyAgent(ptyId))
    if (!options.acceptQueued || !options.requestId) {
      await verifyAgentPromptSubmission({
        baseline,
        readActivity: () => this.getAgentPromptActivity(handle, ptyId, waitTextCache),
        timeoutMs: effectTimeoutMs,
        signal: observationSignal
      })
      return { submits, bytesWritten }
    }
    const binding = this.getTerminalPromptRequestBinding(handle)
    const currentPty = this.ptysById.get(ptyId)
    const foregroundAgent = currentPty?.foregroundAgent
    const launchAgent =
      currentPty?.launchAgent ??
      (currentPty && !isShellInFront(currentPty) ? currentPty.launchCommandAgent : null)
    const settlementAgent = isTerminalSendSettlementAgent(foregroundAgent)
      ? foregroundAgent
      : isTerminalSendSettlementAgent(launchAgent)
        ? launchAgent
        : null
    const inputAccepted: RuntimeTerminalPromptDelivery = {
      requestId: options.requestId,
      stages: ['input_accepted'],
      provider: settlementAgent ?? 'unsupported',
      observation: settlementAgent ? 'supported' : 'unsupported',
      processIncarnation: binding.processIncarnation,
      generation,
      baselineWorkingSequence: baseline.workingSequence,
      baselineExplicitWorkingStartedAt: baseline.explicitWorkingStartedAt,
      baselinePermissionSequence: baseline.permissionSequence,
      submit: withheldFor
        ? { pastedAt, renderWait, withheldFor }
        : { pastedAt, renderWait, enteredAt }
    }
    const checkpoint: RuntimeTerminalSend = {
      handle,
      accepted: true,
      bytesWritten,
      prompt: inputAccepted
    }
    options.onInputAccepted?.(checkpoint)
    // Without a lifecycle verifier, report accepted input; inability to prove submission must not fail Dispatch.
    if (!settlementAgent || withheldFor) {
      return { submits, bytesWritten, prompt: inputAccepted }
    }
    this.registerAgentPromptRequest(
      ptyId,
      generation,
      options.requestId,
      baseline.workingSequence,
      baseline.explicitWorkingStartedAt
    )
    try {
      await verifyAgentPromptSubmission({
        baseline,
        readActivity: () => this.getAgentPromptActivity(handle, ptyId, waitTextCache),
        acceptTurnStart: (evidence) =>
          this.acceptAgentPromptTurnStart(
            ptyId,
            generation,
            options.requestId!,
            baseline.workingSequence,
            baseline.explicitWorkingStartedAt,
            evidence
          ),
        allowOutputEvidence: false,
        signal: observationSignal,
        timeoutMs: options.observationTimeoutMs ?? effectTimeoutMs
      })
      this.forgetAgentPromptRequest(ptyId, generation, options.requestId)
      return {
        submits,
        bytesWritten,
        prompt: {
          ...inputAccepted,
          stages: ['input_accepted', 'turn_started']
        }
      }
    } catch (error) {
      if (error instanceof Error && error.message === 'agent_prompt_stalled') {
        return { submits, bytesWritten, prompt: inputAccepted }
      }
      if (error instanceof Error && error.message === 'agent_prompt_blocked') {
        this.forgetAgentPromptRequest(ptyId, generation, options.requestId)
        return {
          submits,
          bytesWritten,
          prompt: { ...inputAccepted, observation: 'permission' }
        }
      }
      throw error
    }
  }
}
