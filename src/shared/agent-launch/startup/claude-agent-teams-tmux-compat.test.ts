import { expect, it } from 'vitest'
import {
  parseTmuxArgs,
  parseTmuxEnvOverrides,
  renderTmuxFormat,
  tmuxPaneCommand,
  tmuxSendKeysText
} from './claude-agent-teams-tmux-compat'

it('sends consecutive key arguments without inserting spaces', () => {
  expect(tmuxSendKeysText(['hello', ' world', 'Enter'], false)).toBe('hello world\r')
  expect(tmuxSendKeysText(['a', 'b', 'Enter'], true)).toBe('abEnter')
})

it('quotes only the tmux pane arguments a login shell would not parse bare', () => {
  expect(tmuxPaneCommand(['echo one && echo two'], 'darwin')).toBe('echo one && echo two')
  const argv = ['/opt/node@20/bin/node', '--agent-id', 'researcher@team', './x/y:z', 'a b', '']
  expect(tmuxPaneCommand(argv, 'linux')).toBe(
    "/opt/node@20/bin/node --agent-id researcher@team ./x/y:z 'a b' ''"
  )
  expect(tmuxPaneCommand(['cmd', 'a b'], 'win32')).toBe('cmd a b')
})

it('stops tmux flag parsing at the first positional argument', () => {
  const respawn = parseTmuxArgs(
    ['-k', '-t', '%2', '/bin/sh', '-c', 'echo -t foo'],
    ['-c', '-e', '-t'],
    ['-k']
  )
  expect(respawn.values.get('-t')).toEqual(['%2'])
  expect(respawn.values.get('-c')).toBeUndefined()
  expect(respawn.positional).toEqual(['/bin/sh', '-c', 'echo -t foo'])
})

it('filters invalid and reserved tmux -e env overrides case-insensitively', () => {
  expect(
    parseTmuxEnvOverrides([
      'FOO=a=b',
      'TMUX=/evil',
      'tmux_pane=%9',
      'Path=/tmp',
      'MIO_AGENT_TEAMS_TOKEN=x',
      'BAD-KEY=1',
      'NO_EQ'
    ])
  ).toEqual({ FOO: 'a=b' })
})

it('preserves tab-delimited columns in renderTmuxFormat while trimming non-tab formats', () => {
  expect(
    renderTmuxFormat('#{unknown}\t#{client_control_mode}', { client_control_mode: '0' }, '')
  ).toBe('\t0')
  expect(renderTmuxFormat('#{pane_id} #{unknown}', { pane_id: '%2' }, '')).toBe('%2')
})
