import type { ProviderRelayLineReader } from './provider-relay-line-reader'
import type { ProviderRelayFailure } from '../protocol/daemon-provider-relay-protocol'
import type { ProviderChild } from '../../provider-process/provider-child'

/** Pipes the agent's stdout into the line reader; end or a read error finishes it exactly once. */
export function feedProviderRelayStdout(input: {
  stdout: ProviderChild['stdout']
  lines: ProviderRelayLineReader
  fail: (reason: ProviderRelayFailure) => void
  done: () => void
}): void {
  const { stdout, lines, fail, done } = input
  stdout.on('data', (chunk: Buffer) => lines.push(chunk))
  let ending = false
  stdout.once('end', () => {
    if (!ending) {
      ending = true
      void lines.end().then(() => done())
    }
  })
  // A read error loses output: no fragment is published, and the agent is ended with the reason.
  stdout.on('error', () => {
    if (!ending) {
      ending = true
      fail('line-unreadable')
      void lines.dispose().then(() => done())
    }
  })
}
