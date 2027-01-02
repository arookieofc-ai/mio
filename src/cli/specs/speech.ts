import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec } from './command-options'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

export const SPEECH_COMMAND_SPECS: CommandSpec[] = [
  commandSpec('speech openai-key status', {
    summary: 'Show whether this host has an OpenAI key for cloud voice dictation',
    examples: ['mio speech openai-key status --json']
  }),
  {
    path: ['speech', 'openai-key', 'set'],
    summary: 'Save the OpenAI key cloud voice dictation uses on this host, read from stdin',
    usage: 'mio speech openai-key set [--json] < key-file',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: [
      'Reads the key from stdin so it never lands in shell history or a process list.',
      'The host that runs dictation seals it, so a headless `mio serve` host can use it.'
    ],
    examples: [
      'printf %s "$OPENAI_API_KEY" | mio speech openai-key set',
      '$env:OPENAI_API_KEY | mio speech openai-key set'
    ]
  },
  commandSpec('speech openai-key clear', {
    summary: 'Remove the OpenAI key cloud voice dictation uses on this host',
    examples: ['mio speech openai-key clear']
  })
]
