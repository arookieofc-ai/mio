import { TaskDebugDelegation, type DebugDelegation } from './task-debug-delegation'
import type { TaskDebugOperation } from '../../../shared/rpc-contract/editor/task-debug'
import { randomUUID } from 'node:crypto'
import {
  OpenIdeaDebugEventSchema,
  type OpenIdeaDebugFrame,
  type OpenIdeaDebugOperation
} from '../../../shared/rpc-contract/editor/openidea-debug'
import { acquireOpenIdeaProject } from './openidea-project'
import { sameOpenIdeaProjectOwner, type OpenIdeaProjectOwner } from './openidea-project-owner'
import { DebugWorkspaceTasks } from './openidea-debug-tasks'
import { runDebugCommand, startDebugAdapter } from './openidea-debug-command'

type Project = Awaited<ReturnType<typeof acquireOpenIdeaProject>>
type Emit = (frame: OpenIdeaDebugFrame) => void
type PausedThread = { threadId: number; reason: string; sequence: number; restartSent?: boolean }
const channels = new Map<string, OpenIdeaDebugChannel>()
const projectChannels = new WeakMap<Project['server'], OpenIdeaDebugChannel>()

export class OpenIdeaDebugChannel {
  readonly handle = randomUUID()
  readonly delegation = new TaskDebugDelegation(this)
  private readonly history: Extract<OpenIdeaDebugFrame, { kind: 'event' }>[] = []
  private readonly pending = new Set<Promise<unknown>>()
  private readonly pausedThreads = new Map<number, PausedThread>()
  private readonly events
  private readonly disconnect
  private listener?: Emit
  private expiry?: NodeJS.Timeout
  private closing?: Promise<void>
  private sequence = 0
  private launched = false
  private readonly tasks: DebugWorkspaceTasks

  private constructor(
    private readonly held: Project,
    private readonly owner: OpenIdeaProjectOwner,
    binary: string
  ) {
    this.tasks = new DebugWorkspaceTasks(binary, owner)
    this.events = held.server.onEvent<{ type: string; session?: number; event?: unknown }>(
      ({ event }) => {
        if (event.type !== 'debug') {
          return
        }
        const data = OpenIdeaDebugEventSchema.safeParse(event)
        if (!data.success) {
          return
        }
        const { session, event: debugEvent } = data.data
        const frame = { kind: 'event' as const, sequence: ++this.sequence, payload: data.data }
        if (debugEvent.kind === 'stopped') {
          this.pausedThreads.set(session, {
            threadId: debugEvent.threadId,
            reason: debugEvent.reason,
            sequence: frame.sequence
          })
        } else if (debugEvent.kind === 'continued') {
          this.pausedThreads.delete(session)
        } else if (debugEvent.kind === 'terminated' || debugEvent.kind === 'exited') {
          this.pausedThreads.delete(session)
          this.tasks.exited(session)
        }
        if (frame.payload.event.kind === 'output' && frame.payload.event.output.length > 65536) {
          this.history.length = 0
        } else {
          this.history.push(frame)
          if (this.history.length > 256) {
            this.history.shift()
          }
        }
        if (this.listener) {
          try {
            this.listener(frame)
          } catch {
            this.detach(this.listener)
          }
        }
      }
    )
    this.disconnect = held.server.onClose(() => {
      void this.close('OpenIDEA debugger disconnected')
    })
  }

  static find(handle: string, owner: OpenIdeaProjectOwner) {
    const channel = channels.get(handle)
    if (!channel || channel.closing || !sameOpenIdeaProjectOwner(channel.owner, owner)) {
      throw new Error('Debug session has expired')
    }
    return channel
  }

  static async open(binary: string, owner: OpenIdeaProjectOwner) {
    const held = await acquireOpenIdeaProject(binary, owner, 'debugger')
    if (projectChannels.has(held.server)) {
      held.release()
      throw new Error('A debugger is already connected to this project')
    }
    const channel = new OpenIdeaDebugChannel(held, owner, binary)
    channels.set(channel.handle, channel)
    projectChannels.set(held.server, channel)
    try {
      await Promise.all([
        held.server.invoke('debug_replace_breakpoints', { files: {} }),
        held.server.invoke('debug_set_function_breakpoints', { breakpoints: [] }),
        held.server.invoke('debug_set_exception_breakpoints', { choices: {} })
      ])
      return channel
    } catch (error) {
      await channel.close()
      throw error
    }
  }

  subscribe(emit: Emit, after: number) {
    if (this.closing || this.listener) {
      throw new Error('Debug stream is unavailable')
    }
    if (after > this.sequence || after < (this.history[0]?.sequence ?? this.sequence + 1) - 1) {
      throw new Error('Debug stream history has expired')
    }
    clearTimeout(this.expiry)
    this.listener = emit
    try {
      emit({ kind: 'ready', handle: this.handle })
      for (const frame of this.history) {
        if (frame.sequence > after) {
          emit(frame)
        }
      }
    } catch (error) {
      this.detach(emit)
      throw error
    }
    return () => this.detach(emit)
  }

  private detach(emit: Emit): void {
    if (this.listener !== emit) {
      return
    }
    this.listener = undefined
    this.expiry = setTimeout(() => {
      void this.close()
    }, 60_000)
    this.expiry.unref()
  }

  grantTaskControl(grant: DebugDelegation): void {
    if (!this.launched || !this.listener || this.closing || this.pending.size > 0) {
      throw new Error('Wait for the existing debug session to be ready before delegating.')
    }
    this.delegation.allow(grant)
  }

  async runTaskOperation(operation: TaskDebugOperation): Promise<unknown> {
    if (operation.command === 'status') {
      if (this.closing || !this.listener) {
        throw new Error('Debug stream is disconnected')
      }
      const sessions = await this.held.server.invoke<{ id: number }[]>('debug_sessions', {})
      return sessions.map((session) => {
        const stop = this.pausedThreads.get(session.id)
        return {
          ...session,
          stopped: stop ? { threadId: stop.threadId, reason: stop.reason } : null
        }
      })
    }
    return this.runOperation(operation)
  }

  async run(op: OpenIdeaDebugOperation): Promise<unknown> {
    if (op.command !== 'release') {
      this.delegation.assertHumanOperation(op.command)
    }
    return this.runOperation(op)
  }

  private async runOperation(op: OpenIdeaDebugOperation): Promise<unknown> {
    if (op.command === 'release') {
      return this.close()
    }
    if (this.closing || !this.listener) {
      throw new Error('Debug stream is disconnected')
    }
    if (op.command === 'prepare_tasks' && this.launched) {
      throw new Error('Debug session already started')
    }
    if (op.command === 'start') {
      if (this.launched) {
        throw new Error('This debugger already launched a session')
      }
      this.launched = true
    }
    const request =
      op.command === 'prepare_tasks'
        ? this.tasks.prepare(this.held.server, op.tasks, op.watchReadiness === true)
        : op.command === 'start'
          ? this.start(op)
          : op.command === 'restart_frame'
            ? this.restartFrame(op)
            : runDebugCommand(this.held.server, this.owner.root, op)
    this.pending.add(request)
    try {
      return await request
    } finally {
      this.pending.delete(request)
    }
  }

  private async restartFrame(op: Extract<OpenIdeaDebugOperation, { command: 'restart_frame' }>) {
    const paused = this.pausedThreads.get(op.session)
    if (!paused || paused.sequence !== op.stopSequence || paused.restartSent) {
      throw new Error('The debugger is no longer paused at this stack frame.')
    }
    paused.restartSent = true
    try {
      await runDebugCommand(this.held.server, this.owner.root, op)
    } catch (error) {
      paused.restartSent = false
      throw error
    }
  }

  private async start(op: Extract<OpenIdeaDebugOperation, { command: 'start' }>) {
    const { workspaceTasks, ...config } = op.config
    await this.tasks.check(workspaceTasks)
    const id = await startDebugAdapter(this.held.server, this.owner.root, config)
    this.tasks.started(id)
    return id
  }

  close(message = 'Debug session closed'): Promise<void> {
    this.closing ??= Promise.resolve().then(async () => {
      clearTimeout(this.expiry)
      await this.delegation.takeover()
      this.events.dispose()
      this.disconnect.dispose()
      const emit = this.listener
      this.listener = undefined
      try {
        emit?.({ kind: 'closed', message })
      } catch {
        // The transport may have closed before its cleanup reached the channel.
      } finally {
        await this.tasks.stopPreparing()?.catch(() => {})
        await Promise.allSettled(this.pending)
        const server = this.held.server
        try {
          if (!server.closed && this.launched) {
            const sessions = await server.invoke<{ id: number }[]>('debug_sessions', {})
            await Promise.all(
              sessions.map(({ id }) => server.invoke('debug_stop', { session: id }))
            )
          }
        } catch {
          server.close()
        } finally {
          try {
            this.tasks.finish()
          } finally {
            channels.delete(this.handle)
            projectChannels.delete(server)
            this.held.release()
          }
        }
      }
    })
    return this.closing
  }
}
