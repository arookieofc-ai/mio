import { generationArgumentText } from '../../../shared/source-control/ai/generation/generation-argument'
import { textGenerationFailure } from '../../../shared/text-generation/text-generation-failure-copy'
import { killSourceControlAgentProcess } from './source-control-agent-termination'
import { wslDistroForCommand } from '../../../shared/file-access/wsl-paths'
import { prepareWslPrompt, stageLocalPromptFiles } from '../prompts/source-control-prompt-files'
import { argumentBudgetFailure } from './source-control-command-line-budget'
import { removeTree } from '../../../shared/file-write/windows-transient-lock-removal'
import { WindowsCmdLineBreakError } from '@mio/process-host/windows-command-line'
import { WindowsCommandLineBudgetError } from '../../../shared/shell/launch/windows-command-line-budget'
import {
  agentHostFailure,
  finalizeFromAgentOutput,
  userFacingUnsafeWindowsBatchArgs
} from '../failures/source-control-agent-failure'
import {
  CANCELED_GENERATION_RESULT,
  clearLocalGenerationCancelToken,
  localGenerationLaneKey,
  setLocalGenerationCancelToken
} from './source-control-generation-lanes'
import {
  MAX_SOURCE_CONTROL_AGENT_OUTPUT_BYTES,
  SOURCE_CONTROL_GENERATION_TIMEOUT_MS
} from './source-control-generation-limits'
import { createBoundedAgentOutput } from './source-control-output-decoder'
import { attachLocalProcessListeners } from './source-control-local-process-listeners'
import type {
  InternalTextGenerationResult,
  LocalProcessExecution,
  LocalSourceControlPlanInput
} from '../source-control-text-generation-types'

export function runLocalSourceControlPlan(
  input: LocalSourceControlPlanInput
): LocalProcessExecution<InternalTextGenerationResult> {
  let { plan } = input
  const { cwd, operation, laneId } = input
  const distro =
    plan.promptFile || plan.taskFiles?.length ? wslDistroForCommand(cwd, input.wslDistro) : null
  const guest = distro ? prepareWslPrompt(plan, distro) : undefined
  let closed = false
  let promptDirectory: string | undefined
  let markProcessClosed!: () => void
  const processClosed = new Promise<void>((resolve) => {
    markProcessClosed = () => {
      closed = true
      if (promptDirectory) {
        const directory = promptDirectory
        promptDirectory = undefined
        void removeTree(directory).catch((error: unknown) => {
          console.error('[commit-message] Failed to remove generation prompt:', error)
        })
      }
      resolve()
    }
  })
  const labelValue = { label: plan.label }
  const couldNotStart = textGenerationFailure('agentCouldNotStart', labelValue)
  const result = new Promise<InternalTextGenerationResult>((resolve) => {
    void (async () => {
      let child: ReturnType<LocalSourceControlPlanInput['spawnAgent']>
      let canceledBeforeSpawn = input.signal?.aborted ?? false
      const onAbortBeforeSpawn = () => void (canceledBeforeSpawn = true)
      input.signal?.addEventListener('abort', onAbortBeforeSpawn, { once: true })
      try {
        plan =
          guest?.plan ??
          (await stageLocalPromptFiles(plan, (directory) => {
            promptDirectory = directory
          }))
        // Reject oversized argv before opaque E2BIG spawn failure so users can act on the prompt-size limit.
        const budgetFailure = argumentBudgetFailure(plan)
        if (budgetFailure) {
          input.signal?.removeEventListener('abort', onAbortBeforeSpawn)
          markProcessClosed()
          resolve({ success: false, ...budgetFailure })
          return
        }
        if (canceledBeforeSpawn || input.signal?.aborted) {
          input.signal?.removeEventListener('abort', onAbortBeforeSpawn)
          markProcessClosed()
          resolve(CANCELED_GENERATION_RESULT)
          return
        }
        child = input.spawnAgent({
          binary: plan.binary,
          args: plan.args.map(generationArgumentText),
          literalArgIndices: plan.args.flatMap((arg, index) =>
            typeof arg === 'string' ? [] : [index]
          ),
          cwd,
          env: input.env,
          commandEnv: plan.env,
          wslDistro: distro ?? input.wslDistro,
          ...(guest ? { preparation: guest.preparation } : {}),
          stdinMode: 'pipe',
          useCwdForNative: true
        })
      } catch (error) {
        input.signal?.removeEventListener('abort', onAbortBeforeSpawn)
        markProcessClosed()
        if (canceledBeforeSpawn || input.signal?.aborted) {
          resolve(CANCELED_GENERATION_RESULT)
          return
        }
        if (error instanceof WindowsCommandLineBudgetError) {
          resolve({
            success: false,
            ...textGenerationFailure('promptTooLargeForWindows', labelValue)
          })
          return
        }
        if (error instanceof WindowsCmdLineBreakError) {
          resolve({ success: false, ...userFacingUnsafeWindowsBatchArgs(plan.label) })
          return
        }
        console.error('[commit-message] Failed to spawn local generator:', error)
        resolve({ success: false, ...couldNotStart })
        return
      }
      input.signal?.removeEventListener('abort', onAbortBeforeSpawn)
      if (canceledBeforeSpawn || input.signal?.aborted) {
        void killSourceControlAgentProcess(child)
          .catch(() => undefined)
          .finally(markProcessClosed)
        resolve(CANCELED_GENERATION_RESULT)
        return
      }
      const stop = new AbortController()
      const timeoutMs = input.timeoutMs ?? SOURCE_CONTROL_GENERATION_TIMEOUT_MS
      const deadline = Date.now() + timeoutMs
      let outputLimitExceeded = false
      let settled = false
      let canceledByUser = false
      const laneKey = localGenerationLaneKey(operation, cwd, laneId)
      let timer: ReturnType<typeof setTimeout> | null = null
      let terminal = false
      let terminationComplete: Promise<void> | null = null
      let detachChildListeners = (): void => {}
      let detachTerminationListeners = (): void => {}
      const active = (): boolean =>
        !settled && !terminal && !stop.signal.aborted && Date.now() < deadline
      const startTermination = (): void => {
        stop.abort()
        terminationComplete ??= killSourceControlAgentProcess(child).catch((error: unknown) => {
          console.error('[commit-message] Local generator termination failed:', error)
        })
      }
      const markClosedAfterTermination = (): void => {
        if (terminal && settled) {
          void (terminationComplete ?? Promise.resolve()).then(markProcessClosed)
        }
      }
      const finalize = (value: InternalTextGenerationResult): void => {
        if (settled) {
          return
        }
        settled = true
        stop.abort()
        if (timer) {
          clearTimeout(timer)
          timer = null
        }
        detachChildListeners()
        input.signal?.removeEventListener('abort', cancel)
        clearLocalGenerationCancelToken(laneKey, cancel)
        resolve(value)
        markClosedAfterTermination()
      }
      const cancel = (): void => {
        canceledByUser = true
        startTermination()
        finalize(CANCELED_GENERATION_RESULT)
      }
      setLocalGenerationCancelToken(laneKey, cancel)
      input.signal?.addEventListener('abort', cancel, { once: true })
      timer = setTimeout(() => {
        startTermination()
        finalize({
          success: false,
          ...textGenerationFailure('timedOut', {
            seconds: Math.round(timeoutMs / 1000)
          })
        })
      }, timeoutMs)
      const onOutputLimit = (): void => {
        if (settled || outputLimitExceeded) {
          return
        }
        outputLimitExceeded = true
        startTermination()
      }
      const stdout = input.stdout ?? createBoundedAgentOutput(onOutputLimit)
      const stderr = createBoundedAgentOutput(onOutputLimit)
      let outputBytes = 0
      const writeOutput = (chunk: Buffer, output: { write(chunk: Buffer): void }): void => {
        if (settled || outputLimitExceeded) {
          return
        }
        if (outputBytes + chunk.byteLength > MAX_SOURCE_CONTROL_AGENT_OUTPUT_BYTES) {
          onOutputLimit()
          return
        }
        outputBytes += chunk.byteLength
        output.write(chunk)
      }
      const onStdoutData = (chunk: Buffer): void => writeOutput(chunk, stdout)
      const onStderrData = (chunk: Buffer): void => writeOutput(chunk, stderr)
      const onError = (error: Error): void => {
        if (!child.pid) {
          detachTerminationListeners()
          markProcessClosed()
        } else if (!terminal && child.exitCode == null && child.signalCode == null) {
          startTermination()
        }
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          finalize({
            success: false,
            ...textGenerationFailure('agentBinaryNotFound', {
              binary: plan.binary,
              label: plan.label
            })
          })
          return
        }
        console.error('[commit-message] Local generator failed after spawn:', error)
        finalize({ success: false, ...textGenerationFailure('agentFailedToStart', labelValue) })
      }
      const onClose = (code: number | null): void => {
        terminal = true
        stop.abort()
        detachTerminationListeners()
        markClosedAfterTermination()
        if (canceledByUser) {
          finalize(CANCELED_GENERATION_RESULT)
          return
        }
        if (outputLimitExceeded) {
          finalize({ success: false, ...textGenerationFailure('outputTooLarge', labelValue) })
          return
        }
        if (child.outcomeLost) {
          finalize({ success: false, ...agentHostFailure(plan.label) })
          return
        }
        finalize(
          finalizeFromAgentOutput({
            code,
            stdout: stdout.end(),
            stderr: stderr.end(),
            label: plan.label,
            outputFormat: plan.outputFormat,
            operation
          })
        )
      }
      const listenerCleanup = attachLocalProcessListeners({
        child,
        guest,
        active,
        stopSignal: stop.signal,
        onStdoutData,
        onStderrData,
        onError,
        onClose,
        onExit: () => {
          terminal = true
          stop.abort()
          markClosedAfterTermination()
        },
        startTermination,
        isClosed: () => closed,
        setPromptDirectory: (directory) => {
          promptDirectory = directory
        },
        markProcessClosed
      })
      detachChildListeners = listenerCleanup
      detachTerminationListeners = listenerCleanup.detachTerminationListeners
      if (input.signal?.aborted) {
        cancel()
        return
      }
      try {
        if (!guest) {
          child.stdin?.end(plan.stdinPayload ?? undefined)
        } else if (!child.stdin) {
          throw new Error('Generation input is unavailable.')
        }
      } catch (error) {
        startTermination()
        onError(error instanceof Error ? error : new Error(String(error)))
      }
    })()
  })
  return { result, processClosed }
}
