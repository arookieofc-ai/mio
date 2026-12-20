import { describe, expect, it } from 'vitest'
import { classifyRuntimeLongPoll } from './runtime-rpc-long-poll'

describe('runtime long-poll classification', () => {
  it.each([
    'project.architecture.knowledgeGraphAsk',
    'project.architecture.knowledgeGraphGenerate'
  ])('%s propagates Unix connection cancellation', (method) => {
    expect(classifyRuntimeLongPoll({ id: 'request-1', authToken: 'token', method })).toBe('wait')
  })
})
