import { OPENIDEA_METHODS } from './editor/openidea'
import { EAGER_CORE_RPC_METHODS, EAGER_SERVICE_RPC_METHODS } from './eager-rpc-method-registry'
import { BOT_RPC_METHODS } from './bot-rpc-methods'
import { CONNECTOR_METHODS } from './connectors/connector'
import { CONNECTOR_SLACK_MIRROR_METHODS } from './connectors/connector-slack-mirror'
import { GOOGLE_METHODS } from './google'
import { GOOGLE_READ_METHODS } from './google-read'
import { GOOGLE_FILES_METHODS } from './google-files'
import { GOOGLE_WRITE_METHODS } from './google-write'
import { GITLAB_METHODS } from './source-control/gitlab/gitlab'
import { BITBUCKET_METHODS } from './source-control/bitbucket/bitbucket'
import { HOSTED_REVIEW_METHODS } from './source-control/reviews/hosted-review'
import { LINEAR_METHODS } from './integrations/linear/linear'
import { LINEAR_AGENT_ACCESS_METHODS } from './integrations/linear/linear-agent-access'
import { JIRA_METHODS } from './integrations/jira/jira'
import { COMPUTER_METHODS } from './computer/computer'
import { AUTOMATION_METHODS } from './automations/automations'
import { AUTOMATIC_WORK_METHODS } from './automations/automatic-work'
import { ARTIFACT_METHODS } from './artifacts/artifacts'
import { SKILL_METHODS } from './skills/skills'
import { LINK_PREVIEW_METHODS } from './link-preview/link-preview'
import { DIAGNOSTICS_METHODS } from './host-management/diagnostics'
import { OBSERVABILITY_TRACE_METHODS } from './host-management/observability-trace'
import { MANAGED_SERVER_METHODS } from './host-management/managed-server'
import { AI_VAULT_METHODS } from './history/ai-vault'
import { MANAGED_RUNTIME_INSTALL_METHODS } from './host-management/managed-runtime-install'
import { AGENT_CLI_UPDATE_METHODS } from './host-management/agent-cli-update'
import { WSL_HOST_METHODS } from './host-management/wsl-hosts'
import { WSL_MOVE_METHODS } from './host-management/wsl-move'
import { SSH_METHODS } from './ssh/ssh'
import { RUNTIME_ENVIRONMENTS_METHODS } from './runtime-environments/runtime-environments'
import { PEER_REVERSE_RPC_METHODS } from './runtime-environments/peer-reverse-rpc-methods'
import { PLUGIN_METHODS } from './plugins/plugins'
import { PLUGIN_HOST_UI_METHODS } from './plugins/plugin-host-ui-methods'
import { PLUGIN_VIEW_METHODS } from './plugins/plugin-view'
import { PLUGIN_DEV_EMIT_METHODS } from './plugins/plugin-dev-emit'
import { PLUGIN_DEV_REQUEST_METHODS } from './plugins/plugin-dev-request'
import { PLUGIN_INSTALL_METHODS } from './plugins/plugin-install-methods'
import { UPDATER_METHODS } from './updater/updater'
import { PREFLIGHT_METHODS } from './preflight/preflight'
import { WORKSPACE_PORT_METHODS } from './workspace-ports/workspace-ports'
import { NETWORK_PORT_FORWARD_METHODS } from './workspace-ports/network-port-forward'
import { RECIPE_VM_WAKE_METHODS } from './host-management/recipe-vm-wake'
import { ENVIRONMENT_DOCTOR_METHODS } from './host-management/environment-doctor'
import { ENVIRONMENT_PRUNE_METHODS } from './host-management/environment-prune'
import { PAIRING_METHODS } from './pairing/pairing'
import { MOBILE_RELAY_HOSTS_METHODS } from './pairing/mobile-relay-hosts'
import { MOBILE_PROJECT_SECTIONS_METHODS } from './mobile-delivery/mobile-project-sections'
import { MOBILE_WEB_BUNDLE_METHODS } from './mobile-delivery/mobile-web-bundle'
import { ORCHESTRATION_METHODS } from './orchestration/orchestration'
import { PAIRED_SERVER_ASKS_METHODS } from './paired-server-asks/paired-server-asks-methods'
import { REFERENCE_METHODS } from './reference/reference'
import { BROWSER_CORE_METHODS } from './browser/browser-core'
import { BROWSER_IDENTITY_METHODS } from './browser/browser-identity-rpc'
import { BROWSER_EXTRA_METHODS } from './browser/browser-extras'
import { BROWSER_SCREENCAST_METHODS } from './browser/browser-screencast'
import { BROWSER_CLIENT_HOST_METHODS } from './browser/browser-client-host'
import { DESKTOP_BROWSER_BRIDGE_RPC_METHODS } from './browser/desktop-browser-bridge'
import { BROWSER_CLIENT_FILE_CHANNEL_METHODS } from './browser/browser-client-file-channel'
import { BROWSER_NETWORK_TUNNEL_METHODS } from './browser/browser-network-tunnel'
import { USAGE_ANALYTICS_METHODS } from './host-management/usage-analytics'
import { ACCOUNT_METHODS } from './accounts/accounts'
import { CODEX_CONFIG_SYNC_METHODS } from './accounts/codex-config-sync-methods'
import { ANTIGRAVITY_ACCOUNT_METHODS } from './accounts/antigravity-accounts'
import { MIO_ACCOUNT_METHODS } from './mio-account'
import { USAGE_CREDENTIAL_METHODS } from './accounts/usage-credentials'
import { GITHUB_METHODS } from './source-control/github/github'
import { MIOD_MIGRATION_METHODS } from './miod/miod-migration'
import { WORKSPACE_CLEANUP_RUNNER_METHODS } from './workspaces/workspace-cleanup-runner-methods'
import { WORKSPACE_CLEANUP_SCAN_METHODS } from './workspaces/workspace-cleanup-scan-method'
import { WORKTREE_ARCHIVE_METHODS } from './workspaces/worktree-archive-methods'
import { AGENT_CONVERSATION_METHODS } from './agent-conversations/agent-conversation-methods'
import { NOTIFICATION_METHODS } from './notifications/notifications'
import { FILE_METHODS } from './files/files'
import { GIT_METHODS } from './source-control/git/git'
import { PIPELINE_CONFIG_METHODS } from './pipeline-config'
import { PROJECT_ARCHITECTURE_METHODS } from './project-architecture'
import { CLIPBOARD_METHODS } from './clipboard/clipboard'
import { CLI_METHODS } from './cli'
import { MIOD_TERMINAL_CENSUS_METHODS } from './miod/miod-terminal-census'
import { SESSION_TERMINAL_SCROLLBACK_METHODS } from './terminal/session-terminal-scrollback'
import { WORKTREE_AUTO_NAME_METHODS } from './workspaces/worktree-auto-name-methods'
import { TERMINAL_ORPHAN_METHODS } from './terminal/terminal-orphan'
import { AGENT_SESSION_METHODS } from './terminal/agent-session'
import { STRUCTURED_AGENT_SESSION_ATTACHMENT_METHODS } from './structured-sessions/attachments/structured-agent-session-attachments'
import { STRUCTURED_AGENT_SESSION_VISUAL_METHODS } from './structured-sessions/attachments/structured-agent-session-visual'
import { STRUCTURED_AGENT_SESSION_AGENTS_METHODS } from './structured-sessions/catalog/structured-agent-session-agents'
import { STRUCTURED_AGENT_SESSION_METHODS } from './structured-sessions/structured-agent-session'
import { AGENT_ACTIVITY_METHODS } from './workspaces/agent-activity-methods'
import { AGENT_AWAKE_METHODS } from './agent-hooks/agent-awake'
import { AGENT_STATUS_RPC_METHODS } from './agent-hooks/agent-status-rpc'
import { APP_ICON_RPC_METHODS } from './desktop-features/app-icon-rpc'
import { EXPORT_RPC_METHODS } from './desktop-features/export-rpc'
import { NOTEBOOK_RPC_METHODS } from './desktop-features/notebook-rpc'
import { MIO_UNINSTALL_RPC_METHODS } from './desktop-features/mio-uninstall-rpc'
import { GOOGLE_SETUP_RPC_METHODS } from './desktop-features/google-setup-rpc'
import { WSL_DRIVE_PROJECT_RPC_METHODS } from './desktop-features/wsl-drive-project-rpc'
import { TERMINAL_DAEMON_METHODS } from './terminal/terminal-daemon'
import { CLIENT_UI_METHODS } from './client-state/client-ui'
import { ORCA_IMPORT_METHODS } from './client-state/orca-import'
import { AGENT_LAUNCH_METHODS } from './agent-launch/agent-launch'
import { NATIVE_CHAT_METHODS } from './native-chat/native-chat'
import { ATTENTION_METHODS } from './attention/attention'

// Keep registration order and the full RPC/security surface visible in one manifest.
const CORE_RPC_METHODS = [
  ...EAGER_CORE_RPC_METHODS,
  ...ATTENTION_METHODS,
  ...MIOD_TERMINAL_CENSUS_METHODS,
  ...MIOD_MIGRATION_METHODS,
  ...SESSION_TERMINAL_SCROLLBACK_METHODS,
  ...AI_VAULT_METHODS,
  ...ARTIFACT_METHODS,
  ...AUTOMATION_METHODS,
  ...WORKSPACE_CLEANUP_RUNNER_METHODS,
  ...WORKSPACE_CLEANUP_SCAN_METHODS,
  ...WORKTREE_ARCHIVE_METHODS,
  ...AGENT_ACTIVITY_METHODS,
  ...AGENT_AWAKE_METHODS,
  ...AGENT_STATUS_RPC_METHODS,
  ...APP_ICON_RPC_METHODS,
  ...EXPORT_RPC_METHODS,
  ...NOTEBOOK_RPC_METHODS,
  ...MIO_UNINSTALL_RPC_METHODS,
  ...GOOGLE_SETUP_RPC_METHODS,
  ...WSL_DRIVE_PROJECT_RPC_METHODS,
  ...PAIRED_SERVER_ASKS_METHODS,
  ...REFERENCE_METHODS,
  ...AGENT_SESSION_METHODS,
  ...STRUCTURED_AGENT_SESSION_METHODS,
  ...STRUCTURED_AGENT_SESSION_ATTACHMENT_METHODS,
  ...STRUCTURED_AGENT_SESSION_VISUAL_METHODS,
  ...STRUCTURED_AGENT_SESSION_AGENTS_METHODS,
  ...MANAGED_RUNTIME_INSTALL_METHODS,
  ...AGENT_CLI_UPDATE_METHODS,
  ...WSL_HOST_METHODS,
  ...WSL_MOVE_METHODS,
  ...AGENT_LAUNCH_METHODS,
  ...AGENT_CONVERSATION_METHODS,
  ...WORKTREE_AUTO_NAME_METHODS,
  ...CONNECTOR_METHODS,
  ...CONNECTOR_SLACK_MIRROR_METHODS
] as const

const SERVICE_RPC_METHODS = [
  ...EAGER_SERVICE_RPC_METHODS,
  ...OPENIDEA_METHODS,
  ...TERMINAL_ORPHAN_METHODS,
  ...BROWSER_CORE_METHODS,
  ...BROWSER_IDENTITY_METHODS,
  ...BROWSER_SCREENCAST_METHODS,
  ...BROWSER_EXTRA_METHODS,
  ...BROWSER_CLIENT_HOST_METHODS,
  ...DESKTOP_BROWSER_BRIDGE_RPC_METHODS,
  ...BROWSER_CLIENT_FILE_CHANNEL_METHODS,
  ...BROWSER_NETWORK_TUNNEL_METHODS,
  ...ORCHESTRATION_METHODS,
  ...NOTIFICATION_METHODS,
  ...USAGE_ANALYTICS_METHODS,
  ...DIAGNOSTICS_METHODS,
  ...OBSERVABILITY_TRACE_METHODS,
  ...TERMINAL_DAEMON_METHODS,
  ...ACCOUNT_METHODS,
  ...CODEX_CONFIG_SYNC_METHODS,
  ...ANTIGRAVITY_ACCOUNT_METHODS,
  ...MIO_ACCOUNT_METHODS,
  ...GOOGLE_METHODS,
  ...GOOGLE_READ_METHODS,
  ...GOOGLE_FILES_METHODS,
  ...GOOGLE_WRITE_METHODS,
  ...USAGE_CREDENTIAL_METHODS,
  ...PREFLIGHT_METHODS,
  ...COMPUTER_METHODS,
  ...NATIVE_CHAT_METHODS,
  ...FILE_METHODS,
  ...GIT_METHODS,
  ...GITHUB_METHODS,
  ...PIPELINE_CONFIG_METHODS,
  ...PROJECT_ARCHITECTURE_METHODS,
  ...GITLAB_METHODS,
  ...BITBUCKET_METHODS,
  ...HOSTED_REVIEW_METHODS,
  ...LINEAR_METHODS,
  ...LINEAR_AGENT_ACCESS_METHODS,
  ...JIRA_METHODS,
  ...SSH_METHODS,
  ...RUNTIME_ENVIRONMENTS_METHODS,
  ...PEER_REVERSE_RPC_METHODS,
  ...MANAGED_SERVER_METHODS,
  ...RECIPE_VM_WAKE_METHODS,
  ...ENVIRONMENT_DOCTOR_METHODS,
  ...ENVIRONMENT_PRUNE_METHODS,
  ...WORKSPACE_PORT_METHODS,
  ...NETWORK_PORT_FORWARD_METHODS,
  ...LINK_PREVIEW_METHODS,
  ...PLUGIN_METHODS,
  ...PLUGIN_HOST_UI_METHODS,
  ...PLUGIN_VIEW_METHODS,
  ...PLUGIN_DEV_EMIT_METHODS,
  ...PLUGIN_DEV_REQUEST_METHODS,
  ...PLUGIN_INSTALL_METHODS,
  ...SKILL_METHODS,
  ...CLIPBOARD_METHODS,
  ...MOBILE_WEB_BUNDLE_METHODS,
  ...CLIENT_UI_METHODS,
  ...ORCA_IMPORT_METHODS,
  ...PAIRING_METHODS,
  ...MOBILE_RELAY_HOSTS_METHODS,
  ...MOBILE_PROJECT_SECTIONS_METHODS,
  ...UPDATER_METHODS,
  ...AUTOMATIC_WORK_METHODS,
  ...CLI_METHODS
] as const

type ConcatMethods<A extends readonly unknown[], B extends readonly unknown[]> = readonly [
  ...A,
  ...B
]

// Named segments keep declaration serialization bounded without erasing method params.
export const ALL_RPC_METHODS: ConcatMethods<
  ConcatMethods<typeof CORE_RPC_METHODS, typeof BOT_RPC_METHODS>,
  typeof SERVICE_RPC_METHODS
> = [...CORE_RPC_METHODS, ...BOT_RPC_METHODS, ...SERVICE_RPC_METHODS] as const
