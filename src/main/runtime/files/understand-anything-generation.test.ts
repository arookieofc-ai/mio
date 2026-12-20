import { expect, it } from 'vitest'
import {
  cancelUnderstandAnythingGeneration,
  createUnderstandAnythingOutput,
  getUnderstandAnythingGenerationProgress,
  withGraphGeneration
} from './understand-anything-progress'

it('ignores tool output and handles split records and phase transitions for both agents', async () => {
  for (const agent of ['claude', 'codex'] as const) {
    await withGraphGeneration('project', agent, false, async (progress) => {
      const output = createUnderstandAnythingOutput(progress)
      function message(text: string, tool = false) {
        const event =
          agent === 'codex'
            ? {
                type: 'item.completed',
                item: { type: tool ? 'command_execution' : 'agent_message', text }
              }
            : {
                type: 'assistant',
                message: { content: [{ type: tool ? 'tool_use' : 'text', text }] }
              }
        const bytes = Buffer.from(`${JSON.stringify(event)}\n`)
        for (let i = 0; i < bytes.length; i += 7) {
          output.write(bytes.subarray(i, i + 7))
        }
      }
      message('[Phase 2/7] 解析文件\nAnalyzing batch 4/12 (files: local.ts)')
      message('Phase 7/7', true)
      expect(progress).toMatchObject({ phase: 2, phaseCount: 7, batch: 4, batchCount: 12 })
      message('[Phase 3/7]')
      expect(progress.phase).toBe(3)
      expect(progress.batch).toBeUndefined()
      expect(progress.batchCount).toBeUndefined()
      output.write(
        Buffer.from(
          agent === 'codex'
            ? '{"type":"turn.completed"}'
            : '{"type":"result","subtype":"success","is_error":false}'
        )
      )
      expect(output.end()).toBe('completed')
    })
  }
})

it('keeps cancellation scoped to the current run until its process closes', async () => {
  const firstId = await withGraphGeneration(
    'project',
    'codex',
    false,
    async ({ runId }, signal) => {
      expect(cancelUnderstandAnythingGeneration('project', runId)).toBe(true)
      expect(signal.aborted).toBe(true)
      await expect(withGraphGeneration('project', 'claude', true, async () => {})).rejects.toThrow()
      return runId
    }
  )
  await withGraphGeneration('project', 'claude', true, async (_, signal) => {
    expect(cancelUnderstandAnythingGeneration('project', firstId)).toBe(false)
    expect(signal.aborted).toBe(false)
  })
  expect(getUnderstandAnythingGenerationProgress('project')).toBeUndefined()
})
