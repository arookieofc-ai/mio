import { expect, it } from 'vitest'
import { createFakeSpawnedChild } from '../../../shared/__fixtures__/fake-spawned-child'
import { runLocalSourceControlPlan } from './source-control-local-process'
import { createBoundedAgentOutput } from './source-control-output-decoder'
import { MAX_SOURCE_CONTROL_AGENT_OUTPUT_BYTES } from './source-control-generation-limits'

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
