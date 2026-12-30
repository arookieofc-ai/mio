import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { buildWindowsShellMenuEntries } from '@/components/tab-bar/create-menu/tab-bar-windows-shell-options'
import {
  getProjectRuntimeShellMenuMode,
  resolveWindowsPowerShellImplementationSetting
} from '@/components/tab-bar/model/use-tab-bar-runtime-model'
import { getConnectionIdForWorktreeCopy } from '@/lib/workspace/ownership/connection-owner-resolution'
import { resolveWorktreeOperationRouteForHost } from '@/lib/workspace/ownership/worktree-operation-route'
import { getLocalProjectExecutionRuntimeContext } from '@/runtime/hosts/preflight/local-preflight-context'
import {
  getWindowsTerminalCapabilityOwnerKey,
  useWindowsTerminalCapabilities
} from '@/runtime/hosts/capabilities/windows-terminal-capabilities'
import { runtimeTargetForOwnerEnvironment } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStore } from '@/store'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import {
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'

const isWindowsClient = navigator.userAgent.includes('Windows')

export function useWorkspacePanelShellModel(worktreeId: string, hostId: ExecutionHostId) {
  const owner = useAppStore(
    useShallow((state) => {
      const parsedHost = parseExecutionHostId(hostId)
      const route =
        parsedHost?.kind === 'runtime'
          ? null
          : resolveWorktreeOperationRouteForHost(state, worktreeId, hostId)
      const sshConnectionId =
        parsedHost?.kind === 'ssh'
          ? parsedHost.targetId
          : (getConnectionIdForWorktreeCopy(state, worktreeId, hostId) ?? null)
      return {
        runtimeEnvironmentId:
          parsedHost?.kind === 'runtime'
            ? parsedHost.environmentId
            : (route?.runtimeEnvironmentId ?? null),
        sshConnectionId,
        defaultWindowsShell: state.settings?.terminalWindowsShell ?? 'powershell.exe',
        defaultWindowsPowerShellImplementation: resolveWindowsPowerShellImplementationSetting(
          state.settings
        ),
        activeRepoId: state.activeRepoId,
        activeWorktreeId: state.activeWorktreeId,
        projects: state.projects,
        repos: state.repos,
        settings: state.settings,
        worktrees: selectWorktreesByRepo(state)
      }
    })
  )
  const runtimeTarget = useMemo(
    () => runtimeTargetForOwnerEnvironment(owner.runtimeEnvironmentId),
    [owner.runtimeEnvironmentId]
  )
  const capabilityOwnerKey = getWindowsTerminalCapabilityOwnerKey(
    owner.runtimeEnvironmentId,
    owner.sshConnectionId
  )
  const shouldProbeWindowsShellCapabilities =
    isWindowsClient || Boolean(owner.runtimeEnvironmentId?.trim()) || Boolean(owner.sshConnectionId)
  const windowsTerminalCapabilities = useWindowsTerminalCapabilities(
    shouldProbeWindowsShellCapabilities,
    false,
    capabilityOwnerKey,
    runtimeTarget,
    owner.sshConnectionId
  )
  const localProjectRuntime = useMemo(() => {
    if (owner.runtimeEnvironmentId || owner.sshConnectionId) {
      return undefined
    }
    return getLocalProjectExecutionRuntimeContext(
      {
        activeRepoId: owner.activeRepoId,
        activeWorktreeId: owner.activeWorktreeId,
        projects: owner.projects,
        repos: owner.repos,
        settings: owner.settings,
        worktreesByRepo: owner.worktrees
      },
      worktreeId,
      'win32',
      {
        wslAvailable: windowsTerminalCapabilities.isLoading
          ? undefined
          : windowsTerminalCapabilities.wslAvailable,
        availableWslDistros: windowsTerminalCapabilities.isLoading
          ? null
          : windowsTerminalCapabilities.wslDistros
      }
    )
  }, [
    owner.activeRepoId,
    owner.activeWorktreeId,
    owner.projects,
    owner.repos,
    owner.runtimeEnvironmentId,
    owner.settings,
    owner.sshConnectionId,
    owner.worktrees,
    windowsTerminalCapabilities.isLoading,
    windowsTerminalCapabilities.wslAvailable,
    windowsTerminalCapabilities.wslDistros,
    worktreeId
  ])
  const runtimeHostIsNotKnownWindows =
    Boolean(owner.runtimeEnvironmentId?.trim()) &&
    windowsTerminalCapabilities.hostPlatform !== 'win32'
  const windowsShellMenuVisible = owner.sshConnectionId
    ? windowsTerminalCapabilities.hostPlatform === 'win32'
    : (isWindowsClient || windowsTerminalCapabilities.hostPlatform === 'win32') &&
      !runtimeHostIsNotKnownWindows
  return {
    defaultWindowsShell: owner.defaultWindowsShell,
    defaultWindowsPowerShellImplementation: owner.defaultWindowsPowerShellImplementation,
    windowsTerminalCapabilities,
    projectRuntimeShellMenuMode: getProjectRuntimeShellMenuMode(localProjectRuntime),
    showWindowsShellMenu: windowsShellMenuVisible,
    runtimeEnvironmentId: owner.runtimeEnvironmentId,
    hostPlatform: windowsTerminalCapabilities.hostPlatform,
    isWindowsClient,
    worktreeHasRemoteConnection: Boolean(owner.sshConnectionId)
  }
}

export type WorkspacePanelShellModel = ReturnType<typeof useWorkspacePanelShellModel>

export function buildWorkspacePanelWindowsShellMenu(
  model: ReturnType<typeof useWorkspacePanelShellModel>,
  t: Parameters<typeof buildWindowsShellMenuEntries>[1],
  showWindowsShellMenu: boolean
) {
  return buildWindowsShellMenuEntries(
    {
      showWindowsShellMenu,
      hasShellLauncher: true,
      projectRuntimeShellMenuMode: model.projectRuntimeShellMenuMode,
      defaultWindowsShell: model.defaultWindowsShell,
      gitBashAvailable: model.windowsTerminalCapabilities.gitBashAvailable,
      niubashAvailable: model.windowsTerminalCapabilities.niubashAvailable,
      wslAvailable: model.windowsTerminalCapabilities.wslAvailable
    },
    t
  )
}
