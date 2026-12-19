import { randomUUID } from 'node:crypto'
import { StringDecoder } from 'node:string_decoder'
import { createIncrementalNdjsonFramer } from '../../../shared/json-stream/main-process-ndjson-framer'
import type { KnowledgeGraphGenerationProgress } from '../../../shared/architecture/understand-anything-graph'

type Generation = { progress: KnowledgeGraphGenerationProgress; controller: AbortController }
const generations = new Map<string, Generation>()

export function getUnderstandAnythingGenerationProgress(cwd: string) {
  const current = generations.get(cwd)
  return current && { ...current.progress }
}

export function cancelUnderstandAnythingGeneration(cwd: string, runId: string) {
  const current = generations.get(cwd)
  if (current?.progress.runId !== runId) {
    return false
  }
  current.controller.abort()
  return true
}

export async function withGraphGeneration<T>(
  cwd: string,
  agent: KnowledgeGraphGenerationProgress['agent'],
  full: boolean,
  run: (progress: KnowledgeGraphGenerationProgress, signal: AbortSignal) => Promise<T>
): Promise<T> {
  if (generations.has(cwd)) {
    throw new Error('Understand Anything generation is already running for this workspace.')
  }
  const controller = new AbortController()
  const progress: KnowledgeGraphGenerationProgress = {
    runId: randomUUID(),
    status: 'running',
    agent,
    full
  }
  generations.set(cwd, { progress, controller })
  try {
    return await run(progress, controller.signal)
  } finally {
    generations.delete(cwd)
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function updateProgress(progress: KnowledgeGraphGenerationProgress, text: string) {
  for (const match of text.matchAll(/\b(phase|batch)\s+(\d{1,6})\s*(?:\/|of)\s*(\d{1,6})\b/gi)) {
    const current = Number(match[2])
    const total = Number(match[3])
    if (total === 0 || current > total) {
      continue
    }
    if (match[1].toLowerCase() === 'phase') {
      if (progress.phase !== current) {
        delete progress.batch
        delete progress.batchCount
      }
      progress.phase = current
      progress.phaseCount = total
    } else {
      progress.batch = current
      progress.batchCount = total
    }
  }
}

// Only consume assistant messages. Tool results may include arbitrary source text and credentials.
export function createUnderstandAnythingOutput(progress: KnowledgeGraphGenerationProgress) {
  const decoder = new StringDecoder('utf8')
  let completed = false
  let missingSkill = false
  function observe(text: string) {
    updateProgress(progress, text)
    missingSkill = text.trim() === 'UA_SKILL_MISSING'
  }
  function consume(event: unknown) {
    if (!record(event)) {
      return
    }
    if (progress.agent === 'codex') {
      const item = event.item
      if (
        event.type === 'item.completed' &&
        record(item) &&
        item.type === 'agent_message' &&
        typeof item.text === 'string'
      ) {
        observe(item.text)
      } else if (event.type === 'turn.completed' || event.type === 'turn.failed') {
        completed = event.type === 'turn.completed'
      }
      return
    }
    if (event.type === 'result') {
      completed = event.subtype === 'success' && event.is_error === false
      if (typeof event.result === 'string') {
        observe(event.result)
      }
    }
    if (
      event.type === 'assistant' &&
      !event.parent_tool_use_id &&
      record(event.message) &&
      Array.isArray(event.message.content)
    ) {
      for (const part of event.message.content) {
        if (record(part) && part.type === 'text' && typeof part.text === 'string') {
          observe(part.text)
        }
      }
    }
  }
  const framer = createIncrementalNdjsonFramer(consume, () => {}, { maxLineBytes: 512 * 1024 })
  return {
    write(chunk: Buffer) {
      framer.feed(decoder.write(chunk))
    },
    end() {
      framer.feed(`${decoder.end()}\n`)
      if (!completed) {
        return ''
      }
      return missingSkill ? 'UA_SKILL_MISSING' : 'completed'
    }
  }
}
