import type { DaemonCreateOrAttachResult } from '../protocol/daemon-create-or-attach-result'
import type { CreateOrAttachRequest } from '../protocol/daemon-rpc-contract'
import type { PtyIncarnationId } from '../../../shared/terminal/pty/lifecycle/pty-incarnation'
import type { TerminalExitCause } from '../../../shared/terminal/pty/lifecycle/terminal-exit-cause'

export type CreateOrAttachOptions = Omit<
  CreateOrAttachRequest['payload'],
  'historySeed' | 'historySeedTransferId' | 'cancelAfterMs' | 'spawnIntent'
> & {
  historySeedChunks?: readonly string[]
  streamClient: {
    onData: (data: string, rawLength?: number, transformed?: boolean, seq?: number) => void
    onExit: (code: number, incarnationId: PtyIncarnationId, cause?: TerminalExitCause) => void
    /** The child may still run, but its PTY master no longer takes input. */
    onInputClosed?: (incarnationId: PtyIncarnationId) => void
  }
  /** Resolve the adopted owner’s canonical ID before stream callbacks can emit output. */
  onSessionResolved?: (sessionId: string) => void
}

export type CreateOrAttachResult = Omit<DaemonCreateOrAttachResult, 'hostTerminalUsage'> & {
  /** Fresh non-WSL spawns with an explicit cwd only; false means a proven permission denial. */
  cwdReadableByDaemon?: boolean
  wslDistro: string | null
  attachToken: symbol
  incarnationId: PtyIncarnationId
}
