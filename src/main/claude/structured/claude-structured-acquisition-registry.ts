import type { ClaudeStreamJsonConnection } from '../claude-stream-json-connection'
import type { ClaudeStructuredLaunch } from './launch/claude-structured-launch-resolution'
import type { ClaudePromptRegistry } from './permissions/claude-prompt-registry'
import { ClaudeJournalBoundDelivery } from './journal/claude-journal-bound-delivery'
import { cancelProcessAcquisition } from '@mio/process-host/cancel-process-acquisition'

export type ClaudeAcquisitionAttempt = {
  connection: ClaudeStreamJsonConnection | null
  prompts: ClaudePromptRegistry
  delivery: ClaudeJournalBoundDelivery
  published: boolean
  cancelled: boolean
  exitProven: boolean
  finished: Promise<void>
  finish: () => void
  /** The resolved launch: its account words a sign-in failure, its Command a start that exited. */
  launch?: Pick<
    ClaudeStructuredLaunch,
    'account' | 'pathToClaudeCodeExecutable' | 'configuredProgram' | 'prefixArgs'
  >
}

export function createClaudeAcquisitionAttempt(
  prompts: ClaudePromptRegistry
): ClaudeAcquisitionAttempt {
  const { promise: finished, resolve } = Promise.withResolvers<void>()
  const attempt: ClaudeAcquisitionAttempt = {
    connection: null,
    prompts,
    delivery: new ClaudeJournalBoundDelivery(undefined, () => attempt.published),
    published: false,
    cancelled: false,
    exitProven: false,
    finished,
    finish: resolve
  }
  return attempt
}

export class ClaudeAcquisitionRegistry {
  private readonly attempts = new Map<string, ClaudeAcquisitionAttempt>()
  private closing = false

  get size(): number {
    return this.attempts.size
  }

  start(
    sessionId: string,
    prompts: ClaudePromptRegistry
  ): {
    previous: ClaudeAcquisitionAttempt | undefined
    attempt: ClaudeAcquisitionAttempt
  } {
    if (this.closing) {
      throw new Error('claude structured session adapter is closing')
    }
    const previous = this.attempts.get(sessionId)
    const attempt = createClaudeAcquisitionAttempt(prompts)
    this.attempts.set(sessionId, attempt)
    return { previous, attempt }
  }

  assertCurrent(sessionId: string, attempt: ClaudeAcquisitionAttempt): void {
    if (this.closing || attempt.cancelled || this.attempts.get(sessionId) !== attempt) {
      throw new Error(`claude session ${sessionId} was superseded while being acquired`)
    }
  }

  get(sessionId: string): ClaudeAcquisitionAttempt | undefined {
    return this.attempts.get(sessionId)
  }

  deleteIfCurrent(sessionId: string, attempt: ClaudeAcquisitionAttempt): void {
    if (this.attempts.get(sessionId) === attempt) {
      this.attempts.delete(sessionId)
    }
  }

  restoreIfCurrent(
    sessionId: string,
    replacement: ClaudeAcquisitionAttempt,
    previous: ClaudeAcquisitionAttempt
  ): void {
    if (this.attempts.get(sessionId) === replacement) {
      this.attempts.set(sessionId, previous)
    }
  }

  sessionIds(): IterableIterator<string> {
    return this.attempts.keys()
  }

  close(): void {
    this.closing = true
  }
}

export async function cancelClaudeAcquisitionAttempt(
  attempt: ClaudeAcquisitionAttempt | undefined
): Promise<boolean> {
  if (!attempt) {
    return true
  }
  return cancelProcessAcquisition({
    cancel: () => {
      attempt.cancelled = true
      attempt.delivery.dispose()
    },
    connection: () => attempt.connection,
    exitProven: () => attempt.exitProven,
    finished: attempt.finished
  })
}
