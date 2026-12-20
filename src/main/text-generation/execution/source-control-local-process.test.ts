import { expect, it } from 'vitest'
import { createFakeSpawnedChild } from '../../../shared/__fixtures__/fake-spawned-child'
import { runLocalSourceControlPlan } from './source-control-local-process'
import { createBoundedAgentOutput } from './source-control-output-decoder'
import { MAX_SOURCE_CONTROL_AGENT_OUTPUT_BYTES } from './source-control-generation-limits'

async function waitForProcessListeners(child: ReturnType<typeof createFakeSpawnedChild>) {
  while (
    child.stdout.listenerCount('data') === 0 ||
    child.listenerCount('close') === 0 ||
    child.stdin.listenerCount('close') === 0
  ) {
    await new Promise((resolve) => setImmediate(resolve))
  }
}

async function closeAfterResult(
  child: ReturnType<typeof createFakeSpawnedChild>,
  execution: ReturnType<typeof runLocalSourceControlPlan>
) {
  let closed = false
  void execution.processClosed.then(() => {
    closed = true
  })
  await new Promise((resolve) => setImmediate(resolve))
  expect(closed).toBe(false)
  child.emit('close', 137)
  await execution.processClosed
  expect(closed).toBe(true)
}

// A pipe can cut a UTF-8 character in two; neither half may become U+FFFD in the generated text.
it('keeps a UTF-8 character that arrives split across two stdout chunks', async () => {
  const child = createFakeSpawnedChild()
  const execution = runLocalSourceControlPlan({
    plan: { binary: 'agent', args: [], stdinPayload: null, label: 'agent' },
    cwd: process.cwd(),
    env: {},
    operation: 'commit-message',
    spawnAgent: () => child
  })
  while (child.stdout.listenerCount('data') === 0 || child.listenerCount('close') === 0) {
    await new Promise((resolve) => setImmediate(resolve))
  }
  const bytes = Buffer.from('修复终端乱码')
  child.stdout.emit('data', bytes.subarray(0, 2))
  child.stdout.emit('data', bytes.subarray(2))
  child.emit('close', 0)
  expect(await execution.result).toEqual({
    success: true,
    rawOutput: '修复终端乱码',
    agentLabel: 'agent'
  })
  await execution.processClosed
})

it('keeps output at the UTF-8 byte limit and rejects the next byte', () => {
  let limited = false
  const output = createBoundedAgentOutput(() => {
    limited = true
  })
  const character = Buffer.from('界')
  output.write(Buffer.alloc(MAX_SOURCE_CONTROL_AGENT_OUTPUT_BYTES - character.byteLength, 'a'))
  output.write(character.subarray(0, 2))
  output.write(character.subarray(2))

  expect(limited).toBe(false)
  expect(output.end()).toBe(
    `${'a'.repeat(MAX_SOURCE_CONTROL_AGENT_OUTPUT_BYTES - character.byteLength)}界`
  )

  output.write(Buffer.from('x'))
  expect(limited).toBe(true)
})

it('terminates a child when abort fires during spawn', async () => {
  const controller = new AbortController()
  const child = createFakeSpawnedChild(0)
  const execution = runLocalSourceControlPlan({
    plan: { binary: 'agent', args: [], stdinPayload: null, label: 'agent' },
    cwd: process.cwd(),
    env: {},
    operation: 'commit-message',
    signal: controller.signal,
    spawnAgent: () => {
      controller.abort()
      return child
    }
  })

  await expect(execution.result).resolves.toEqual({
    success: false,
    error: 'Generation canceled.',
    canceled: true
  })
  await execution.processClosed
})

it('keeps termination observation attached after post-spawn cancellation and timeout', async () => {
  for (const timeoutMs of [undefined, 1]) {
    const controller = new AbortController()
    const child = createFakeSpawnedChild(0)
    const execution = runLocalSourceControlPlan({
      plan: { binary: 'agent', args: [], stdinPayload: null, label: 'agent' },
      cwd: process.cwd(),
      env: {},
      operation: 'commit-message',
      ...(timeoutMs === undefined ? { signal: controller.signal } : { timeoutMs }),
      spawnAgent: () => child
    })
    await waitForProcessListeners(child)
    if (timeoutMs === undefined) {
      controller.abort()
      await expect(execution.result).resolves.toMatchObject({ canceled: true })
    } else {
      await expect(execution.result).resolves.toMatchObject({ errorCode: 'timedOut' })
    }
    await closeAfterResult(child, execution)
  }
})

it('keeps termination observation attached after a child error and stdin close', async () => {
  const child = createFakeSpawnedChild(0)
  const execution = runLocalSourceControlPlan({
    plan: { binary: 'agent', args: [], stdinPayload: null, label: 'agent' },
    cwd: process.cwd(),
    env: {},
    operation: 'commit-message',
    spawnAgent: () => child
  })
  await waitForProcessListeners(child)
  child.emit('error', new Error('child failed'))
  await expect(execution.result).resolves.toMatchObject({ errorCode: 'agentFailedToStart' })
  await execution.processClosed

  if (process.platform === 'win32') {
    const guestChild = createFakeSpawnedChild(0)
    Object.defineProperty(guestChild.stdin, 'writableEnded', { configurable: true, value: false })
    const guestExecution = runLocalSourceControlPlan({
      plan: {
        binary: 'agent',
        args: ['{prompt-file}'],
        stdinPayload: 'prompt',
        promptFile: { content: 'prompt', argIndex: 0 },
        label: 'agent'
      },
      cwd: '\\\\wsl.localhost\\Ubuntu\\repo',
      env: {},
      operation: 'commit-message',
      spawnAgent: () => guestChild
    })
    await waitForProcessListeners(guestChild)
    guestChild.stdin.emit('close')
    await expect(guestExecution.result).resolves.toMatchObject({ errorCode: 'agentFailedToStart' })
    await guestExecution.processClosed
  }
})

it('applies the shared output budget to custom stdout and stderr together', async () => {
  const child = createFakeSpawnedChild()
  const stdout = {
    write: (chunk: Buffer) => chunk,
    end: () => ''
  }
  const execution = runLocalSourceControlPlan({
    plan: { binary: 'agent', args: [], stdinPayload: null, label: 'agent' },
    cwd: process.cwd(),
    env: {},
    operation: 'understand-anything',
    stdout,
    spawnAgent: () => child
  })
  await waitForProcessListeners(child)
  child.stdout.emit('data', Buffer.alloc(MAX_SOURCE_CONTROL_AGENT_OUTPUT_BYTES - 1, 'a'))
  child.stderr.emit('data', Buffer.from('ab'))
  child.emit('close', 137)
  await expect(execution.result).resolves.toMatchObject({
    success: false,
    errorCode: 'outputTooLarge'
  })
  await execution.processClosed
  expect(child.kill).toHaveBeenCalled()
})
