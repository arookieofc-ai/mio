import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import { command, optional, required, commandSpec } from './command-options'
import { browserCommand, elementRef, withBrowserPageTarget } from './browser-page-target'

const mouseButton = optional('button', '<left|right|middle|back|forward>')

export const BROWSER_ADVANCED_COMMAND_SPECS: CommandSpec[] = withBrowserPageTarget([
  {
    ...command(
      'extension list',
      'List installed browser extensions and their enabled state',
      optional('profile', '<id>')
    ),
    notes: ['Desktop only. Defaults to the default browser profile on this Mio host.']
  },
  {
    path: ['extension', 'reload'],
    summary: 'Reload an installed unpacked browser extension',
    usage:
      'mio extension reload <extension-id> [--json] | mio extension reload --path <folder> [--json]',
    positionalArgs: ['extension-id'],
    allowedFlags: [...GLOBAL_FLAGS, 'extension-id', 'path'],
    notes: [
      'Desktop only. --path selects an already installed unpacked source folder; it never installs one.',
      'Like the Settings reload button, this restarts the extension in every profile where it is enabled.'
    ]
  },
  browserCommand(
    'cookie get',
    'Get cookies for the active tab (optionally filter by URL)',
    optional('url', '<url>')
  ),
  {
    ...browserCommand(
      'cookie set',
      'Set a cookie',
      required('name', '<n>'),
      required('value', '<v>'),
      optional('domain', '<d>'),
      optional('path', '<p>'),
      optional('secure'),
      optional('httpOnly'),
      optional('sameSite', '<s>'),
      optional('expires', '<epoch>')
    ),
    booleanFlags: ['secure', 'httpOnly']
  },
  commandSpec('cookie delete --name <n> [--domain <d>] [--url <u>] [--worktree <selector>]', {
    destructive: true,
    summary: 'Delete a cookie by name'
  }),
  browserCommand(
    'viewport',
    'Set browser viewport size',
    required('width', '<w>'),
    required('height', '<h>'),
    optional('scale', '<n>'),
    optional('mobile')
  ),
  browserCommand(
    'geolocation',
    'Override browser geolocation',
    required('latitude', '<lat>'),
    required('longitude', '<lon>'),
    optional('accuracy', '<n>')
  ),
  browserCommand(
    'intercept enable',
    'Enable request interception (pause matching requests)',
    optional('patterns', '<glob,...>')
  ),
  browserCommand('intercept disable', 'Disable request interception'),
  browserCommand('intercept list', 'List paused (intercepted) requests'),
  browserCommand('capture start', 'Start capturing console and network events'),
  browserCommand('capture stop', 'Stop capturing console and network events'),
  browserCommand('console', 'Show captured console log entries', optional('limit', '<n>')),
  browserCommand('network', 'Show captured network requests', optional('limit', '<n>')),
  browserCommand('dblclick', 'Double-click element by ref', elementRef),
  browserCommand('forward', 'Navigate forward in browser history'),
  browserCommand('scrollintoview', 'Scroll element into view', elementRef),
  browserCommand(
    'get',
    'Get element property (text, html, value, url, title, count, box)',
    required('what', '<property>'),
    optional('element', '<ref>')
  ),
  browserCommand(
    'is',
    'Check element state (visible, enabled, checked)',
    required('what', '<state>'),
    elementRef
  ),
  browserCommand('inserttext', 'Insert text without key events', required('text')),
  browserCommand(
    'mouse move',
    'Move mouse to x,y coordinates',
    required('x', '<n>'),
    required('y', '<n>')
  ),
  browserCommand('mouse down', 'Press mouse button', mouseButton),
  browserCommand('mouse up', 'Release mouse button', mouseButton),
  browserCommand('mouse wheel', 'Scroll wheel', required('dy', '<n>'), optional('dx', '<n>')),
  browserCommand(
    'find',
    'Find element by semantic locator and perform action',
    required('locator', '<type>'),
    required('value', '<text>'),
    required('action'),
    optional('text', '<text>')
  ),
  browserCommand('set device', 'Emulate a device', required('name', '<device>')),
  browserCommand('set offline', 'Toggle offline mode', optional('state', '<on|off>')),
  browserCommand('set headers', 'Set extra HTTP headers', required('headers', '<json>')),
  browserCommand(
    'set credentials',
    'Set HTTP auth credentials',
    required('user'),
    required('pass')
  ),
  browserCommand(
    'set media',
    'Set color scheme and reduced motion preferences (omitted ones reset to no preference)',
    optional('color-scheme', '<dark|light>'),
    optional('reduced-motion', '<reduce|no-preference>')
  ),
  browserCommand('clipboard read', 'Read clipboard contents'),
  browserCommand('clipboard write', 'Write text to clipboard', required('text')),
  browserCommand('dialog accept', 'Accept a browser dialog', optional('text', '<text>')),
  browserCommand('dialog dismiss', 'Dismiss a browser dialog'),
  browserCommand('storage local get', 'Get a localStorage value by key', required('key')),
  browserCommand(
    'storage local set',
    'Set a localStorage value',
    required('key'),
    required('value')
  ),
  commandSpec('storage local clear [--worktree <selector>]', {
    destructive: true,
    summary: 'Clear all localStorage'
  }),
  browserCommand('storage session get', 'Get a sessionStorage value by key', required('key')),
  browserCommand(
    'storage session set',
    'Set a sessionStorage value',
    required('key'),
    required('value')
  ),
  commandSpec('storage session clear [--worktree <selector>]', {
    destructive: true,
    summary: 'Clear all sessionStorage'
  }),
  browserCommand(
    'download',
    'Download a file by clicking a selector',
    required('selector', '<ref>'),
    required('path')
  ),
  browserCommand('highlight', 'Highlight an element by selector', required('selector', '<ref>'))
])
