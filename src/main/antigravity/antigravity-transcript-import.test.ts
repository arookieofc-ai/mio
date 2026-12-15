import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { findStructuredAgentSessionAdoptionTranscript } from '../runtime/agent-session/ownership/structured-agent-session-adoption-transcript'
import { ANTIGRAVITY_TRANSCRIPT_IMPORT } from './antigravity-transcript-import'

it('adopts a retired managed transcript under its original home and rejects a different conversation', async () => {
  const state = await mkdtemp(join(tmpdir(), 'mio-agy-adoption-'))
  try {
    const original = join(state, 'antigravity-chat')
    const folder = join(
      original,
      'antigravity-acp',
      'brain',
      'old-chat',
      '.system_generated',
      'logs'
    )
    await mkdir(folder, { recursive: true })
    const compact = join(folder, 'transcript.jsonl')
    const full = join(folder, 'transcript_full.jsonl')
    await writeFile(compact, '{}\n')
    await writeFile(full, '{}\n')
    const input = {
      settings: {},
      agent: 'antigravity',
      transcriptImport: ANTIGRAVITY_TRANSCRIPT_IMPORT,
      selectedAccountHome: { variable: 'GEMINI_HOME', path: join(state, 'antigravity-agy-chat') },
      launchEnv: {},
      workspaceCwd: state,
      providerSessionId: 'old-chat'
    }
    const { adoption } = await findStructuredAgentSessionAdoptionTranscript(input)
    expect(adoption.accountHome).toEqual({ variable: 'GEMINI_HOME', path: original })
    expect(adoption.transcriptPath).toEqual(await realpath(full))
    const matched = () => ({ kind: 'matched' as const, transcriptPath: compact })
    const fromHook = await findStructuredAgentSessionAdoptionTranscript({
      ...input,
      resolveTranscriptSource: matched
    })
    expect(fromHook.adoption).toEqual(adoption)
    await expect(
      findStructuredAgentSessionAdoptionTranscript({
        ...input,
        providerSessionId: 'other-chat',
        resolveTranscriptSource: matched
      })
    ).rejects.toThrow()
  } finally {
    await rm(state, { recursive: true, force: true })
  }
})
