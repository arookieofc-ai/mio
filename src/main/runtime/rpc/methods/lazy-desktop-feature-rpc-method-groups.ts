import { prefixRpcMethodGroup, type LazyRpcMethodGroup } from '../lazy-rpc-method-group'

export const LAZY_DESKTOP_FEATURE_RPC_METHOD_GROUPS: readonly LazyRpcMethodGroup[] = [
  prefixRpcMethodGroup(
    ['plugins.'],
    async () => {
      const [
        { PLUGIN_METHODS },
        { PLUGIN_HOST_UI_METHODS },
        { PLUGIN_VIEW_METHODS },
        { PLUGIN_DEV_EMIT_METHODS },
        { PLUGIN_DEV_REQUEST_METHODS },
        { PLUGIN_INSTALL_METHODS }
      ] = await Promise.all([
        import('./plugins/plugins'),
        import('./plugins/plugin-host-ui-methods'),
        import('./plugins/plugin-view'),
        import('./plugins/plugin-dev-emit'),
        import('./plugins/plugin-dev-request'),
        import('./plugins/plugin-install-methods')
      ])
      return [
        ...PLUGIN_METHODS,
        ...PLUGIN_HOST_UI_METHODS,
        ...PLUGIN_VIEW_METHODS,
        ...PLUGIN_DEV_EMIT_METHODS,
        ...PLUGIN_DEV_REQUEST_METHODS,
        ...PLUGIN_INSTALL_METHODS
      ]
    },
    { streamingNames: ['plugins.subscribe'] }
  ),
  prefixRpcMethodGroup(
    ['agentStatus.'],
    async () => (await import('./agent-hooks/agent-status-rpc')).AGENT_STATUS_RPC_METHODS,
    { streamingNames: ['agentStatus.subscribe'] }
  ),
  prefixRpcMethodGroup(
    ['appIcon.'],
    async () => (await import('./desktop-features/app-icon-rpc')).APP_ICON_RPC_METHODS
  ),
  prefixRpcMethodGroup(
    ['export.'],
    async () => (await import('./desktop-features/export-rpc')).EXPORT_RPC_METHODS
  ),
  prefixRpcMethodGroup(
    ['notebook.'],
    async () => (await import('./desktop-features/notebook-rpc')).NOTEBOOK_RPC_METHODS,
    { streamingNames: ['notebook.subscribeFrames'] }
  ),
  prefixRpcMethodGroup(
    ['mioUninstall.'],
    async () => (await import('./desktop-features/mio-uninstall-rpc')).MIO_UNINSTALL_RPC_METHODS
  ),
  prefixRpcMethodGroup(
    ['googleSetup.'],
    async () => (await import('./desktop-features/google-setup-rpc')).GOOGLE_SETUP_RPC_METHODS
  ),
  prefixRpcMethodGroup(
    ['wslDriveProject.'],
    async () =>
      (await import('./desktop-features/wsl-drive-project-rpc')).WSL_DRIVE_PROJECT_RPC_METHODS
  )
]
