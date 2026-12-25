import assert from 'node:assert/strict'
import { OpenIdeaDebugChannel } from '../../../../src/main/editor/openidea/openidea-debug-channel'
import { acquireOpenIdeaProject } from '../../../../src/main/editor/openidea/openidea-project'
import type { OpenIdeaDebugFrame } from '../../../../src/shared/rpc-contract/editor/openidea-debug'

export async function verifyDebugChannel(
  binary: string,
  root: string,
  program: string,
  python: string
) {
  const owner = { root, worktreeId: 'smoke-workspace', caller: 'smoke-device', inheritTrust: true }
  const held = await acquireOpenIdeaProject(binary, owner)
  try {
    const channel = await OpenIdeaDebugChannel.open(binary, owner)
    try {
      const stopped = Promise.withResolvers<number>()
      const stepped = Promise.withResolvers<void>()
      const exited = Promise.withResolvers<void>()
      let stopSequence = 0
      const observe = (frame: OpenIdeaDebugFrame) => {
        if (frame.kind !== 'event') {
          return
        }
        const event = frame.payload.event
        if (event.kind === 'stopped') {
          if (stopSequence === 0) {
            stopSequence = frame.sequence
            stopped.resolve(event.threadId)
          } else if (frame.sequence > stopSequence) {
            stepped.resolve()
          }
        } else if (event.kind === 'terminated') {
          exited.resolve()
        }
      }
      const detach = channel.subscribe(observe, 0)
      await channel.run({
        command: 'set_breakpoints',
        path: program,
        breakpoints: [{ line: 2, enabled: true }]
      })
      const session = await channel.run({
        command: 'start',
        config: {
          name: 'Mio smoke',
          adapter: 'debugpy',
          request: 'launch',
          program,
          args: [],
          cwd: root,
          env: {},
          extraJson: JSON.stringify({ python, console: 'internalConsole' })
        }
      })
      assert.ok(typeof session === 'number')
      const signal = AbortSignal.timeout(30_000)
      const deadline = new Promise<never>((_, reject) =>
        signal.addEventListener('abort', () => reject(new Error('Timed out waiting for debugpy')), {
          once: true
        })
      )
      const threadId = await Promise.race([stopped.promise, deadline])
      detach()
      assert.throws(() =>
        OpenIdeaDebugChannel.find(channel.handle, { ...owner, caller: 'another-device' })
      )
      assert.throws(() =>
        OpenIdeaDebugChannel.find(channel.handle, { ...owner, worktreeId: 'another-workspace' })
      )
      await assert.rejects(channel.run({ command: 'resume', session, threadId }), /disconnected/)
      const resumed = OpenIdeaDebugChannel.find(channel.handle, owner)
      const replay: number[] = []
      resumed.subscribe((frame) => {
        if (frame.kind === 'event') {
          replay.push(frame.sequence)
          observe(frame)
        }
      }, stopSequence - 1)
      assert.equal(replay[0], stopSequence)
      async function verifyStop(line: number, value: string) {
        const frames = await resumed.run({
          command: 'stack_trace',
          session: Number(session),
          threadId
        })
        assert.ok(Array.isArray(frames) && frames[0]?.line === line)
        const result = await resumed.run({
          command: 'evaluate_in',
          session: Number(session),
          frameId: frames[0].id,
          expression: 'value',
          context: 'watch'
        })
        assert.ok(
          result && typeof result === 'object' && 'value' in result && result.value === value
        )
      }
      await verifyStop(2, '40')
      await resumed.run({ command: 'step_over', session, threadId })
      await Promise.race([stepped.promise, deadline])
      await verifyStop(3, '42')
      await resumed.run({ command: 'resume', session, threadId })
      await Promise.race([exited.promise, deadline])
    } finally {
      await channel.close()
    }
  } finally {
    held.server.close()
    held.release()
  }
}
