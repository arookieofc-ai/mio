import { EventEmitter } from 'node:events'
import type { ClientChannel } from 'ssh2'
import type { CodexChannelProcess } from '../../codex/app-server/codex-app-server-process'
import type { ProviderProcessExit } from '../../provider-process/managed-provider-process'
import { STDERR_TAIL_MAX_CHARS } from '../../provider-process/managed-provider-process'
import { ROOT_ONLY_GRACEFUL_EXIT_MS } from '../../provider-process/provider-process-close'
import type { DirectSshAgent } from './direct-ssh-agent'
import { sshCodexCommand, sshCodexReady } from './direct-ssh-codex-command'

async function openGateway(agent: DirectSshAgent, signal: AbortSignal, model?: string) {
  const { openMagpieSshInference } = await import('../../magpie/magpie-ssh-inference')
  const { openSshReverseForward } = await import('../port-forwarding/ssh-reverse-forward')
  signal.throwIfAborted()
  const inference = await openMagpieSshInference(model)
  try {
    signal.throwIfAborted()
    const forward = await openSshReverseForward(agent.currentConnection(), inference.port, signal)
    return {
      model: inference.model,
      selectModel: inference.selectModel,
      token: inference.token,
      remotePort: forward.remotePort,
      closed: forward.closed,
      close() {
        forward.close()
        inference.close()
      }
    }
  } catch (error) {
    inference.close()
    throw error
  }
}

function readRemotePid(channel: ClientChannel, signal: AbortSignal, stderr: () => string) {
  return new Promise<number>((resolve, reject) => {
    let banner = ''
    function cleanup() {
      channel.pause()
      channel.off('data', read)
      channel.off('end', failed)
      channel.off('close', failed)
      channel.off('error', failed)
      signal.removeEventListener('abort', abort)
    }
    function failed(error?: unknown) {
      cleanup()
      reject(
        error instanceof Error
          ? error
          : new Error(stderr().trim() || 'SSH closed before Codex started.')
      )
    }
    function abort() {
      failed(signal.reason)
    }
    function read(chunk: Buffer) {
      banner += chunk.toString('utf8')
      if (banner.length > 16_384) {
        failed(new Error('Unexpected output while starting remote Codex.'))
        return
      }
      const lines = banner.split('\n')
      banner = lines.pop() ?? ''
      for (const line of lines) {
        try {
          const pid = sshCodexReady(line)
          if (pid) {
            cleanup()
            resolve(pid)
            return
          }
        } catch (error) {
          failed(error)
          return
        }
      }
    }
    channel.once('end', failed)
    channel.once('close', failed)
    channel.once('error', failed)
    signal.addEventListener('abort', abort, { once: true })
    channel.on('data', read)
    if (signal.aborted) {
      abort()
    }
  })
}

/** The SSH channel owns this writer. Its PID is informational and never a local signal target. */
export async function openSshCodexChannel(
  agent: DirectSshAgent,
  model?: string,
  signal?: AbortSignal
): Promise<CodexChannelProcess> {
  const deadline = AbortSignal.timeout(45_000)
  const startup = signal ? AbortSignal.any([signal, deadline]) : deadline
  const gateway = agent.mode === 'magpie' ? await openGateway(agent, startup, model) : null
  let stream: ClientChannel | undefined
  try {
    startup.throwIfAborted()
    const command = sshCodexCommand(agent.root, gateway ?? undefined)
    // System SSH keeps this signal for the channel's lifetime.
    const channel = await agent.currentConnection().exec(command, { signal })
    stream = channel
    let stderr = ''
    const stderrTail = () => (gateway ? stderr.replaceAll(gateway.token, '[redacted]') : stderr)
    channel.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-STDERR_TAIL_MAX_CHARS)
    })
    const pid = await readRemotePid(channel, startup, stderrTail)
    agent.currentConnection()
    startup.throwIfAborted()
    const child = Object.assign(new EventEmitter(), { pid, stdin: channel, stdout: channel })
    let exit: ProviderProcessExit | undefined
    let closing: Promise<void> | undefined
    let exited!: () => void
    const ended = new Promise<void>((resolve) => {
      exited = resolve
    })
    const finish = (code?: number) => {
      if (exit) {
        return
      }
      exit = {
        code: typeof code === 'number' ? code : null,
        signal: null,
        processless: false,
        ...(typeof code !== 'number' ? { outcomeLost: true } : {})
      }
      signal?.removeEventListener('abort', stop)
      gateway?.close()
      exited()
      child.emit('exit', exit)
      child.emit('close')
    }
    const stop = () => {
      if (!exit) {
        channel.close()
        finish()
      }
    }
    channel.once('close', finish)
    channel.once('end', () => {
      channel.end()
      finish()
    })
    channel.once('error', stop)
    signal?.addEventListener('abort', stop, { once: true })
    void gateway?.closed.then(stop)
    channel.write(`${gateway?.token ?? 'start'}\n`)
    return {
      child,
      beforeTurn(nextModel) {
        agent.currentConnection()
        if (nextModel) {
          gateway?.selectModel(nextModel)
        }
      },
      spawnAbsence: null,
      get rootVerdict() {
        return exit ? 'exited' : 'live'
      },
      get lastCloseResult() {
        return exit && closing ? { root: 'exited' as const, tree: null } : null
      },
      stderrTail,
      onExit(listener) {
        if (exit) {
          listener(exit)
        } else {
          child.once('exit', listener)
        }
      },
      async close() {
        if (!exit && !closing) {
          channel.end()
          const timer = setTimeout(stop, ROOT_ONLY_GRACEFUL_EXIT_MS)
          closing = ended.finally(() => clearTimeout(timer))
        }
        await closing
        return { root: 'exited', tree: null }
      }
    }
  } catch (error) {
    stream?.close()
    gateway?.close()
    throw error
  }
}
