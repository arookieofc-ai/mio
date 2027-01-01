import type { CommandSpec } from '../discovery/command-spec'
import { localCommand } from './local-command'

export const VM_COMMAND_SPECS: CommandSpec[] = [
  localCommand('vm recipe doctor <recipe-id> [--repo-path <path>] [--provision|--connect]', {
    summary: 'Validate a per-workspace environment recipe without provisioning by default',
    positionalArgs: ['recipe-id'],
    notes: [
      'Reads environmentRecipes from mio.yaml in the repo path, validates the selected recipe, and reports agent-friendly checks.',
      'This default mode is non-destructive and does not run the recipe command.',
      'Use --provision or --connect to run the recipe, validate its result, and run cleanup when configured.'
    ],
    examples: [
      'mio vm recipe doctor cloud-sandbox',
      'mio vm recipe doctor cloud-sandbox --repo-path /path/to/repo --json',
      'mio vm recipe doctor cloud-sandbox --provision --json'
    ]
  })
]
