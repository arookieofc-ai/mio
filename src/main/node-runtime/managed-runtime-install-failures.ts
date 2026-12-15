// Install failure classification and copy: which errors recur on every retry, and what the user reads.
import {
  excerptAgentFailureOutput,
  sanitizeAgentFailureDetail,
  stripAnsiControlSequences
} from '../../shared/source-control/ai/generation/commit-message-agent-output'
import type { ManagedRuntimeStartFailure } from './managed-runtime-release'

/** The whole archive downloaded and its hash isn't the pinned one: the release itself differs. */
export class ArchiveHashMismatchError extends Error {}

/** The downloaded release ran in its check and refused to start, or answered as another version. */
export class RuntimeStartRefusedError extends Error {
  constructor(
    message: string,
    options: ErrorOptions,
    readonly ranAndRefused: boolean
  ) {
    super(message, options)
  }
}

/** A failure that recurs on every attempt: the whole archive isn't the pinned one, or the release
 *  ran and refused to start on this host. Timeouts, disk, network, HTTP and odd-sized bodies may pass. */
export function isFinalInstallFailure(error: unknown): boolean {
  return (
    error instanceof ArchiveHashMismatchError ||
    (error instanceof RuntimeStartRefusedError && error.ranAndRefused)
  )
}

export function installFailureText(label: string, error: unknown, deadline: AbortSignal): string {
  const message = error instanceof Error ? error.message : String(error)
  if (deadline.aborted) {
    return `Installing ${label} took longer than 45 minutes. Try again.`
  }
  return isChecksumMismatch(error)
    ? `The ${label} download did not match its pinned checksum, so nothing was installed.`
    : message
}

export function isChecksumMismatch(error: unknown): boolean {
  return error instanceof Error && /checksum mismatch/.test(error.message)
}

export function startFailureText(failure: ManagedRuntimeStartFailure): string {
  switch (failure.kind) {
    case 'timeout':
      return `It timed out after ${Math.round(failure.timeoutMs / 1000)} seconds.`
    case 'version': {
      const answered = sanitizeAgentFailureDetail(stripAnsiControlSequences(failure.answered))
      return `It answered as version ${answered ?? 'unknown'}, expected ${failure.expected}.`
    }
    case 'exit': {
      const { code, signal } = failure.exit
      const status = code !== null ? `code ${code}` : `signal ${signal ?? 'unknown'}`
      const detail = sanitizeAgentFailureDetail(excerptAgentFailureOutput('', failure.stderr))
      return detail ? `It exited with ${status}: ${detail}` : `It exited with ${status}.`
    }
  }
}
