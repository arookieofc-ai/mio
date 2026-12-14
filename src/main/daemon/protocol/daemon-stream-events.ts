import type { TerminalGitHubPRLink } from '../../../shared/terminal/links/terminal-github-pr-link-detector'
import type { PtyIncarnationId } from '../../../shared/terminal/pty/lifecycle/pty-incarnation'
import type { TerminalExitCause } from '../../../shared/terminal/pty/lifecycle/terminal-exit-cause'

type SessionEvent<Event extends string, Payload> = {
  type: 'event'
  event: Event
  sessionId: string
  payload: Payload
}

export type DataEvent = SessionEvent<
  'data',
  {
    data: string
    seq?: number
    rawLength?: number
    transformed?: boolean
    /** Legacy v23 name retained for old adapter fixtures. */
    sequenceChars?: number
  }
>

/** Older daemons omit cause; treat it as unknown instead of inferring a cause from the exit code (STA-4536). */
export type ExitEvent = SessionEvent<
  'exit',
  { code: number; incarnationId?: PtyIncarnationId; cause?: TerminalExitCause }
>

export type TerminalErrorEvent = SessionEvent<'terminalError', { message: string }>

// Handoffs and gaps must share byte-stream order; older mains tolerate unknown events.

/** Transfer scan authority at this stream position, including incomplete escapes and deferred subscriptions. */
export type SessionBackgroundMarkerEvent = SessionEvent<
  'sessionBackgroundMarker',
  {
    background: boolean
    scanSeedAnsi?: string
    mode2031PendingSubscribe?: true
  }
>

/** Only the monitoring stream loses bytes; the daemon emulator retains the complete terminal model. */
export type DataGapEvent = SessionEvent<'dataGap', { droppedChars: number; sequenceChars?: number }>

/** Daemon-authoritative notifications; main retains title/status scanning to include its synthetic frames. */
export type DaemonTransientFact =
  | { kind: 'bell' }
  | { kind: 'command-finished'; exitCode: number | null }
  | { kind: 'pr-link'; link: TerminalGitHubPRLink }
  | { kind: '2031-subscribe' }
  | { kind: '2031-unsubscribe' }
  /** The foreground process exited or a late lookup found an agent; older mains ignore unknown kinds. */
  | { kind: 'foreground-changed' }

export type TransientFactEvent = SessionEvent<'transientFact', DaemonTransientFact>

/** The child may still run, but its PTY master no longer takes input; older mains ignore this. */
export type InputClosedEvent = SessionEvent<'inputClosed', { incarnationId: PtyIncarnationId }>

export type DaemonEvent =
  | DataEvent
  | ExitEvent
  | TerminalErrorEvent
  | SessionBackgroundMarkerEvent
  | DataGapEvent
  | TransientFactEvent
  | InputClosedEvent
