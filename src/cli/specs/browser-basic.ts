import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import { command, optional, required, commandSpec } from './command-options'
import { browserCommand, elementRef, withBrowserPageTarget } from './browser-page-target'
import { BROWSER_IDENTITY_COMMAND_SPECS } from './browser-identity'
import { BROWSER_WAIT_DEFAULT_TIMEOUT_MS } from '../../shared/browser/automation/browser-wait-timeout'

export const BROWSER_BASIC_COMMAND_SPECS: CommandSpec[] = withBrowserPageTarget([
  ...BROWSER_IDENTITY_COMMAND_SPECS,
  {
    ...browserCommand(
      'open-url',
      'Open a URL on the paired client that hosts this terminal',
      required('url')
    ),
    notes: ['`mio <http(s) url>` is shorthand, so headless terminals can use mio as BROWSER.']
  },
  commandSpec(
    'snapshot [--interactive] [--compact] [--depth <n>] [--selector <css>] [--urls] [--delta | --full] [--worktree <selector>]',
    {
      summary: 'Capture an accessibility snapshot of the active browser tab',
      notes: [
        'Without flags the snapshot is the whole accessibility tree, including page text.',
        'Each page keeps one --delta baseline: a navigation, a large change or different flags return the whole tree again and replace it.'
      ]
    }
  ),
  {
    ...browserCommand(
      'screenshot',
      'Save a viewport screenshot of the active browser tab and print its path',
      optional('format', '<png|jpeg>'),
      optional('if-changed'),
      optional('annotate')
    ),
    notes: [
      "In Mio's desktop browser the image is in CSS pixels, so its x/y match page coordinates for `mio mouse`."
    ]
  },
  browserCommand('click', 'Click a browser element by ref', elementRef),
  commandSpec('fill --element <ref> (--value <text> | --value-stdin) [--worktree <selector>]', {
    summary: 'Clear and fill a browser input by ref',
    notes: ['--value-stdin drops one trailing newline and rejects empty input.']
  }),
  browserCommand('type', 'Type text at the current browser focus', required('input', '<text>')),
  browserCommand('select', 'Select a dropdown option by ref', elementRef, required('value')),
  browserCommand(
    'scroll',
    'Scroll the browser viewport',
    required('direction', '<up|down>'),
    optional('amount', '<pixels>')
  ),
  browserCommand('goto', 'Navigate the active browser tab to a URL', required('url')),
  browserCommand('back', 'Navigate back in browser history'),
  browserCommand('reload', 'Reload the active browser tab'),
  browserCommand(
    'eval',
    'Evaluate JavaScript in the browser page context',
    required('expression', '<js>')
  ),
  {
    ...browserCommand(
      'wait',
      'Wait for element, text, URL, load state, JS condition, or timeout',
      optional('selector', '<sel>'),
      optional('timeout', '<ms>'),
      optional('text', '<text>'),
      optional('url', '<pattern>'),
      optional('load', '<state>'),
      optional('fn', '<js>'),
      optional('state', '<hidden|visible>')
    ),
    notes: [
      `With a condition, --timeout is how long to wait for it (default ${BROWSER_WAIT_DEFAULT_TIMEOUT_MS} ms). Without one, --timeout is a plain pause.`
    ]
  },
  browserCommand('check', 'Check a checkbox/radio by ref', elementRef),
  browserCommand('uncheck', 'Uncheck a checkbox/radio by ref', elementRef),
  browserCommand('focus', 'Focus a browser element by ref', elementRef),
  browserCommand('clear', 'Clear an input element by ref', elementRef),
  browserCommand('select-all', 'Select all text in an input by ref', elementRef),
  browserCommand(
    'keypress',
    'Press a key (Enter, Tab, Escape, ArrowDown, etc.)',
    required('key', '<name>')
  ),
  browserCommand('pdf', 'Save the active browser tab as a PDF and print its path'),
  browserCommand(
    'full-screenshot',
    'Save a full-page screenshot (beyond viewport) and print its path',
    optional('format', '<png|jpeg>')
  ),
  browserCommand('hover', 'Hover over a browser element by ref', elementRef),
  browserCommand(
    'drag',
    'Drag from one element to another',
    required('from', '<ref>'),
    required('to', '<ref>')
  ),
  browserCommand(
    'upload',
    'Upload files to a file input, or to the one a picker button opens',
    elementRef,
    required('files', '<path,...>')
  ),
  {
    ...command(
      'tab list',
      'List open browser tabs',
      optional('worktree', '<selector|all>'),
      optional('show-profile')
    ),
    notes: [
      'Without --worktree, lists the current worktree, or every worktree when none resolves. Pass --worktree all to list every worktree.'
    ]
  },
  {
    path: ['tab', 'show'],
    summary: 'Show one browser tab by page id',
    usage: 'mio tab show --page <id> [--worktree <selector>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'worktree']
  },
  {
    path: ['tab', 'annotations'],
    summary: "Show the notes the user left on a browser tab and hasn't sent yet",
    usage: 'mio tab annotations [--page <id>] [--worktree <selector>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'worktree']
  },
  command('tab current', 'Show the current browser tab', optional('worktree', '<selector|all>')),
  {
    path: ['tab', 'switch'],
    summary: 'Switch the active browser tab',
    usage: 'mio tab switch (--index <n> | --page <id>) [--worktree <selector>] [--focus] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'index', 'worktree', 'focus']
  },
  {
    ...command(
      'tab create',
      'Create a new browser tab in the current worktree',
      optional('url', '<url>'),
      optional('worktree', '<selector>'),
      optional('profile', '<id>'),
      optional('split', '<right|left|down|up>'),
      optional('headless'),
      optional('focus')
    ),
    booleanFlags: ['headless'],
    notes: [
      "The tab opens behind the visible one; --focus shows it in its worktree without switching worktrees. On a Linux server, WSL or SSH host, the tab opens on the Mio desktop that shows that host's tabs, and the command fails when none can. --headless opens it in the host's own headless browser instead, which no desktop or phone shows."
    ]
  },
  command('tab profile list', 'List browser session profiles available to browser tabs'),
  command(
    'tab profile create',
    'Create a browser session profile for browser tabs',
    required('label', '<name>'),
    optional('scope', '<isolated|imported>')
  ),
  commandSpec('tab profile delete --profile <id>', {
    destructive: true,
    summary: 'Delete a browser session profile used by browser tabs'
  }),
  command(
    'tab profile set-default',
    'Set the default browser profile for new tabs on this host',
    required('profile', '<id|default>')
  ),
  {
    path: ['tab', 'profile', 'set'],
    summary: 'Switch a browser tab to a different browser profile',
    usage: 'mio tab profile set (--page <id> | --worktree <selector>) --profile <id> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'profile', 'worktree']
  },
  {
    path: ['tab', 'profile', 'show'],
    summary: 'Show the browser profile bound to a tab',
    usage: 'mio tab profile show --page <id> [--worktree <selector>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'worktree']
  },
  {
    path: ['tab', 'profile', 'use-default'],
    summary: 'Switch a browser tab back to the default browser profile',
    usage: 'mio tab profile use-default --page <id> [--worktree <selector>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'worktree']
  },
  {
    path: ['tab', 'profile', 'clone'],
    summary: 'Clone a browser tab into a different browser profile',
    usage: 'mio tab profile clone --profile <id> [--page <id>] [--worktree <selector>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'profile', 'worktree']
  },
  commandSpec('tab close [--index <n>] [--worktree <selector>]', {
    destructive: true,
    summary: 'Close a browser tab'
  }),
  commandSpec('exec --command "<agent-browser command>" [--worktree <selector>]', {
    summary: 'Run any agent-browser command against the active browser tab'
  })
])
