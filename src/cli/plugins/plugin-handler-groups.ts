import { commandKeys } from '../discovery/command-spec'
import { PLUGIN_AUTHORING_COMMAND_SPECS } from '../specs/plugin'
import { PLUGIN_INSTALL_COMMAND_SPECS } from '../specs/plugin-install'
import type { HandlerGroup } from '../dispatch/handler-group-manifest'

// Authoring runs offline; runtime commands reach the Mio host. Split so authoring never loads the RPC graph.
export const PLUGIN_HANDLER_GROUPS: readonly HandlerGroup[] = [
  {
    name: 'plugin-authoring',
    keys: commandKeys(PLUGIN_AUTHORING_COMMAND_SPECS),
    load: async () => (await import('./authoring/plugin-authoring.js')).PLUGIN_AUTHORING_HANDLERS
  },
  {
    name: 'plugin-runtime',
    keys: [
      'plugin list',
      'plugin logs',
      'plugin enable',
      'plugin disable',
      'plugin system on',
      'plugin system off',
      'plugin restart',
      'plugin dev load',
      'plugin dev reload',
      'plugin dev inspect',
      'plugin dev unload'
    ],
    load: async () => (await import('./plugin-runtime.js')).PLUGIN_RUNTIME_HANDLERS
  },
  {
    name: 'plugin-dev-watch',
    keys: ['plugin dev watch'],
    load: async () => (await import('./dev-watch/plugin-dev-watch.js')).PLUGIN_DEV_WATCH_HANDLERS
  },
  {
    name: 'plugin-dev-emit',
    keys: ['plugin dev emit', 'plugin dev hook'],
    load: async () => (await import('./plugin-dev-emit.js')).PLUGIN_DEV_EMIT_HANDLERS
  },
  {
    name: 'plugin-dev-request',
    keys: ['plugin dev request'],
    load: async () => (await import('./plugin-dev-request.js')).PLUGIN_DEV_REQUEST_HANDLERS
  },
  {
    name: 'plugin-view',
    keys: ['plugin open', 'plugin shot'],
    load: async () => (await import('./view/plugin-view.js')).PLUGIN_VIEW_HANDLERS
  },
  {
    name: 'plugin-install',
    keys: commandKeys(PLUGIN_INSTALL_COMMAND_SPECS),
    load: async () => (await import('./plugin-install.js')).PLUGIN_INSTALL_HANDLERS
  }
]
