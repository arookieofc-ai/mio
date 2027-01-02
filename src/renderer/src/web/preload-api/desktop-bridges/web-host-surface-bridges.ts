import type { BitbucketApi } from '../../../../../shared/desktop-api/api/hosted-review/hosted-review-api'
import type { LocalhostWorktreeLabelsApi } from '../../../../../shared/desktop-api/api/workspaces/workspace-port-api'
import type { MioUninstallApi } from '../../../../../shared/desktop-api/api/mio-uninstall/mio-uninstall-api'
import type { WslDriveProjectApi } from '../../../../../shared/desktop-api/api/wsl/wsl-drive-project-api'
import type { FeedbackApi } from '../../../../../shared/desktop-api/api/diagnostics/crash-report-api'
import type { EphemeralVmApi } from '../../../../../shared/desktop-api/api/cloud-workspaces/ephemeral-vm-api'
import type { BrowserPasswordsApi } from '../../../../../shared/desktop-api/api/browser/browser-passwords-api'
import type { PetApi } from '../../../../../shared/desktop-api/api/pets/pet-api'
import type { AutomationsApi } from '../../../../../shared/desktop-api/api/automations/automation-api'
import type { MioUninstallPlan } from '../../../../../shared/uninstall/mio-uninstall-types'
import type { LocalhostWorktreeLabelResult } from '../../../../../shared/workspace/ports/localhost-worktree-labels'
import type {
  WslDriveProjectConversionResult,
  WslDriveProjectPreview
} from '../../../../../shared/wsl-move/wsl-drive-project-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { translate } from '@/i18n/i18n'
import { invokePlugin, isTauriNativeHost } from '../../tauri-native-host'
import { callRuntimeResult } from '../../runtime/client/web-runtime-calls'
import { requireActiveEnvironmentOrNull } from '../../runtime/client/web-runtime-session'
import { noopUnsubscribe } from '../web-storage'

export function createWebBitbucketApi(): BitbucketApi {
  return {
    status: () => callRuntimeResult('bitbucket.status'),
    connect: (args) => callRuntimeResult('bitbucket.connect', args),
    disconnect: () => callRuntimeResult('bitbucket.disconnect')
  }
}

export function createWebLocalhostWorktreeLabelsApi(): LocalhostWorktreeLabelsApi {
  return {
    register: (route) =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult<LocalhostWorktreeLabelResult>(
            'workspacePorts.registerLocalhostLabel',
            route
          )
        : Promise.resolve({ label: '', url: route.targetUrl })
  }
}

export function createWebMioUninstallApi(): MioUninstallApi {
  let lastPlan: MioUninstallPlan | null = null
  return {
    getPlan: async () => {
      const plan = await callRuntimeResult<MioUninstallPlan>('mioUninstall.getPlan')
      lastPlan = plan
      return plan
    },
    runStep: async (args) => {
      const plan = await callRuntimeResult<MioUninstallPlan>('mioUninstall.runStep', args, 60_000)
      lastPlan = plan
      return plan
    },
    finish: async (action) => {
      if (action === 'quit') {
        await window.api.app.quit()
        return
      }
      if (action === 'reveal-app') {
        const appPath = lastPlan?.appPath
        if (appPath) {
          await window.api.shell.openInFileManager(appPath, LOCAL_EXECUTION_HOST_ID)
        }
        return
      }
      if (action === 'open-windows-uninstaller' && isTauriNativeHost()) {
        await invokePlugin('opener', 'open_url', {
          url: 'ms-settings:appsfeatures',
          with: null
        }).catch(() => {})
      }
    }
  }
}

export function createWebWslDriveProjectApi(): WslDriveProjectApi {
  return {
    preview: (projectId) =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult<WslDriveProjectPreview>('wslDriveProject.preview', { projectId })
        : Promise.resolve({
            projectId,
            distro: null,
            repos: [],
            blockers: [{ kind: 'not-wsl-runtime' }]
          }),
    convert: (request) =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult<WslDriveProjectConversionResult>('wslDriveProject.convert', request)
        : Promise.resolve({ ok: false, blockers: [{ kind: 'not-wsl-runtime' }] })
  }
}

export function createWebFeedbackApi(): FeedbackApi {
  return {
    submit: async () => ({
      ok: false,
      status: null,
      error: translate(
        'auto.web.desktopBridges.feedbackSubmitUnavailable',
        'In-app feedback submission is currently unavailable. Please open a GitHub issue or reach out on Discord.'
      )
    })
  }
}

const EPHEMERAL_VM_UNAVAILABLE_MESSAGE = 'Ephemeral VM recipes are unavailable on this Mio host.'

export function createWebEphemeralVmApi(): EphemeralVmApi {
  return {
    listRecipes: async () => ({
      status: 'ok',
      repoPath: null,
      recipes: [],
      diagnostics: []
    }),
    listRecipeCatalog: async () => [],
    listCredentialEnvNames: async () => [],
    doctor: async ({ recipeId }) => ({
      recipeId,
      repoPath: '',
      ok: false,
      checks: [
        {
          id: 'recipe.execution_target',
          status: 'fail',
          message: EPHEMERAL_VM_UNAVAILABLE_MESSAGE
        }
      ]
    }),
    provision: async () => ({
      ok: false,
      stderr: '',
      stdout: '',
      error: EPHEMERAL_VM_UNAVAILABLE_MESSAGE
    }),
    cancelProvision: async () => ({ cancelled: false }),
    onProvisionEvent: () => noopUnsubscribe,
    listRuntimes: async () => [],
    attachWorkspace: () => Promise.reject(new Error(EPHEMERAL_VM_UNAVAILABLE_MESSAGE)),
    resumeWorkspace: async () => ({ ok: true, runtime: null }),
    suspendWorkspace: async () => ({ ok: true, runtime: null }),
    onRuntimesChanged: () => noopUnsubscribe,
    cleanup: () => Promise.reject(new Error(EPHEMERAL_VM_UNAVAILABLE_MESSAGE)),
    stopCleanup: () => Promise.reject(new Error(EPHEMERAL_VM_UNAVAILABLE_MESSAGE)),
    forgetRuntime: async () => {},
    getCleanupCommand: async ({ runtimeId }) => ({
      runtimeId,
      command: null,
      payloadJson: '{}',
      cleanupDisabled: true,
      message: EPHEMERAL_VM_UNAVAILABLE_MESSAGE
    }),
    publishPendingCheckouts: () => {},
    listPendingCheckouts: async () => [],
    onPendingCheckoutsChanged: () => noopUnsubscribe
  }
}

export function createWebBrowserPasswordsApi(): BrowserPasswordsApi {
  return {
    getStatus: async () => null,
    list: async () => [],
    getEntryDetails: async () => ({ ok: false, reason: 'unavailable' }),
    addEntry: async () => ({ ok: false, reason: 'unavailable' }),
    updateEntry: async () => ({ ok: false, reason: 'unavailable' }),
    deleteAll: async () => ({ ok: false, reason: 'unavailable' }),
    copyPassword: async () => ({ ok: false, reason: 'unavailable' }),
    deleteEntry: async () => false,
    listNever: async () => [],
    removeNever: async () => false,
    importCsv: async () => ({ ok: false, reason: 'unavailable' }),
    importFromBrowser: async () => ({ ok: false, reason: 'unavailable' }),
    respondSavePrompt: async () => false,
    fillLogin: async () => ({ ok: false, reason: 'unavailable' }),
    onSavePrompt: () => noopUnsubscribe,
    onSavePromptClosed: () => noopUnsubscribe,
    onFieldFocus: () => noopUnsubscribe,
    onFieldBlur: () => noopUnsubscribe
  }
}

export function createWebPetApi(): PetApi {
  return {
    import: async () => null,
    importPetBundle: async () => null,
    read: async () => null,
    delete: async () => {}
  }
}

export function createWebAutomationsApi(): AutomationsApi {
  return {
    listExternalManagerForOwner: async () => ({
      manager: null,
      error: null,
      updatedAt: Date.now()
    }),
    runExternalActionForOwner: async () => {},
    retainExternalScopes: async () => {},
    snapshotWorkspaceName: async () => 0,
    onChanged: () => noopUnsubscribe
  }
}
