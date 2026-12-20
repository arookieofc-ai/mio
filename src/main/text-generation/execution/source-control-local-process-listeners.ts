import { producePromptRecords } from '../prompts/source-control-prompt-producer'
import type { SpawnedSourceControlAgentProcess } from '../source-control-text-generation-types'

type GuestPrompt = {
  cleanupPath: string
  observe(chunk: Buffer, diagnostic: (bytes: Buffer) => void): boolean
  records(): Iterable<string>
}

type AttachLocalProcessListenersInput = {
  child: SpawnedSourceControlAgentProcess
  guest?: GuestPrompt
  active: () => boolean
  stopSignal: AbortSignal
  onStdoutData: (chunk: Buffer) => void
  onStderrData: (chunk: Buffer) => void
  onError: (error: Error) => void
  onClose: (code: number | null) => void
  onExit: () => void
  startTermination: () => void
  isClosed: () => boolean
  setPromptDirectory: (directory: string) => void
  markProcessClosed: () => void
}

type LocalProcessListenerCleanup = (() => void) & {
  detachTerminationListeners: () => void
}

export function attachLocalProcessListeners(
  input: AttachLocalProcessListenersInput
): LocalProcessListenerCleanup {
  const {
    child,
    guest,
    active,
    stopSignal,
    onStdoutData,
    onStderrData,
    onError,
    onClose,
    onExit,
    startTermination,
    isClosed,
    setPromptDirectory,
    markProcessClosed
  } = input
  const onStdinError = (error: Error): void => {
    if (!active()) {
      return
    }
    startTermination()
    onError(error)
  }
  const onStdinClose = (): void => {
    if (!guest || !active() || child.stdin?.writableEnded) {
      return
    }
    startTermination()
    onError(new Error('Generation input closed.'))
  }
  const onGuestStderrData = (chunk: Buffer): void => {
    if (!guest?.observe(chunk, onStderrData)) {
      return
    }
    setPromptDirectory(guest.cleanupPath)
    if (isClosed()) {
      markProcessClosed()
    }
    if (active() && child.stdin) {
      void producePromptRecords(child.stdin, guest.records(), stopSignal, active).catch(
        (error: unknown) => {
          if (active()) {
            startTermination()
            onError(error instanceof Error ? error : new Error(String(error)))
          }
        }
      )
    }
  }

  child.stdin?.on?.('error', onStdinError)
  child.stdin?.on?.('close', onStdinClose)
  child.stdout?.on('data', onStdoutData)
  if (guest) {
    child.stderr?.on('data', onGuestStderrData)
  } else {
    child.stderr?.on('data', onStderrData)
  }
  child.on('error', onError)
  child.on('close', onClose)
  child.on('exit', onExit)

  const detach: LocalProcessListenerCleanup = Object.assign(
    () => {
      child.stdout?.off?.('data', onStdoutData)
      child.stderr?.off?.('data', guest ? onGuestStderrData : onStderrData)
      child.stdin?.off?.('error', onStdinError)
      child.stdin?.off?.('close', onStdinClose)
      child.off?.('error', onError)
    },
    {
      detachTerminationListeners: () => {
        child.off?.('close', onClose)
        child.off?.('exit', onExit)
      }
    }
  )
  return detach
}
