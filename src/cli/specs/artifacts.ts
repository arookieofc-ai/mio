import type { CommandSpec } from '../discovery/command-spec'
import { LOCAL_COMMAND_FLAGS } from '../arguments/args'
import { commandWithFlags } from './command-options'

const artifactCommand = commandWithFlags([...LOCAL_COMMAND_FLAGS, 'api-url'])

export const ARTIFACT_COMMAND_SPECS: CommandSpec[] = [
  artifactCommand('artifacts share <file> [--api-url <url>]', {
    summary: 'Share an HTML or Markdown file with your Mio account',
    positionalArgs: ['file'],
    examples: ['mio artifacts share ./report.html', 'mio artifacts share ./notes.md --json']
  }),
  artifactCommand('artifacts update <file> [--api-url <url>]', {
    summary: 'Update a file previously shared from this Mio profile',
    positionalArgs: ['file']
  }),
  artifactCommand('artifacts unshare <file> [--api-url <url>]', {
    destructive: true,
    summary: 'Delete the artifact associated with a previously shared file',
    positionalArgs: ['file']
  }),
  artifactCommand('artifacts list [--cursor <cursor>] [--api-url <url>]', {
    summary: 'List artifacts owned by the signed-in Mio account'
  }),
  artifactCommand('artifacts delete <id> [--api-url <url>]', {
    aliases: [['artifacts', 'rm']],
    destructive: true,
    summary: 'Delete an artifact owned by the signed-in Mio account',
    positionalArgs: ['id']
  })
]
