import { useEffect } from 'react'
import { useAppStore } from '@/store/index'
import { getLocalPreflightContext } from '@/runtime/hosts/preflight/local-preflight-context'
import {
  getProviderRuntimeContextKey,
  useProviderRuntimeSessionValue
} from '@/runtime/hosts/observations/provider-runtime-context'
import {
  deriveIntegrationConnectionStatus,
  type IntegrationConnectionStatus
} from './use-integration-connection-status'
import type { FeatureWallWorkflow } from '../../../../../../shared/feature-education/explore/feature-wall-workflows'
import { localPreflightContextKey } from '../../../../runtime/hosts/preflight/local-preflight-context-key'

export type FeatureWallTaskSourcePresentation = {
  workflow: FeatureWallWorkflow
  hasConnectedTaskSource: boolean
  // Hide disconnected setup until provider checks settle to prevent flashes for connected users.
  isCheckingTaskSources: boolean
}

export function useFeatureWallTaskSourcePresentation(
  isOpen: boolean,
  selected: FeatureWallWorkflow
): FeatureWallTaskSourcePresentation {
  const preflight = useSetupPreflight()
  const trackers = useSetupTrackers()
  const settings = useAppStore((s) => s.settings)
  const expectedPreflightContextKey = useAppStore((s) =>
    localPreflightContextKey(getLocalPreflightContext(s))
  )
  const providerRuntimeContextKey = useProviderRuntimeSessionValue(() =>
    getProviderRuntimeContextKey(settings)
  )
  const taskSourceStatus = useSetupTaskSourceStatus(
    isOpen,
    preflight,
    trackers,
    expectedPreflightContextKey,
    providerRuntimeContextKey
  )

  return {
    workflow: selected,
    hasConnectedTaskSource: taskSourceStatus.trackerConnected,
    isCheckingTaskSources: taskSourceStatus.checking
  }
}

export function useSetupPreflight() {
  return {
    preflightStatus: useAppStore((s) => s.preflightStatus),
    preflightStatusChecked: useAppStore((s) => s.preflightStatusChecked),
    preflightStatusContextKey: useAppStore((s) => s.preflightStatusContextKey),
    preflightStatusError: useAppStore((s) => s.preflightStatusError),
    preflightStatusLoading: useAppStore((s) => s.preflightStatusLoading),
    refreshPreflightStatus: useAppStore((s) => s.refreshPreflightStatus)
  }
}

export function useSetupTrackers() {
  return {
    linearStatus: useAppStore((s) => s.linearStatus),
    linearStatusChecked: useAppStore((s) => s.linearStatusChecked),
    linearStatusContextKey: useAppStore((s) => s.linearStatusContextKey),
    checkLinearConnection: useAppStore((s) => s.checkLinearConnection),
    jiraStatus: useAppStore((s) => s.jiraStatus),
    jiraStatusChecked: useAppStore((s) => s.jiraStatusChecked),
    jiraStatusContextKey: useAppStore((s) => s.jiraStatusContextKey),
    checkJiraConnection: useAppStore((s) => s.checkJiraConnection)
  }
}

export function useSetupTaskSourceStatus(
  enabled: boolean,
  preflight: ReturnType<typeof useSetupPreflight>,
  trackers: ReturnType<typeof useSetupTrackers>,
  expectedPreflightContextKey: string,
  providerRuntimeContextKey: string
): IntegrationConnectionStatus {
  const { preflightStatusChecked, preflightStatusContextKey, refreshPreflightStatus } = preflight
  const {
    linearStatusChecked,
    linearStatusContextKey,
    checkLinearConnection,
    jiraStatusChecked,
    jiraStatusContextKey,
    checkJiraConnection
  } = trackers
  useEffect(() => {
    if (!enabled) {
      return
    }
    // Refresh connection facts before choosing setup-oriented tour copy.
    if (preflightStatusContextKey !== expectedPreflightContextKey || !preflightStatusChecked) {
      void refreshPreflightStatus()
    }
    if (linearStatusContextKey !== providerRuntimeContextKey || !linearStatusChecked) {
      void checkLinearConnection()
    }
    if (jiraStatusContextKey !== providerRuntimeContextKey || !jiraStatusChecked) {
      void checkJiraConnection()
    }
  }, [
    checkJiraConnection,
    checkLinearConnection,
    expectedPreflightContextKey,
    enabled,
    jiraStatusChecked,
    jiraStatusContextKey,
    linearStatusChecked,
    linearStatusContextKey,
    preflightStatusContextKey,
    preflightStatusChecked,
    providerRuntimeContextKey,
    refreshPreflightStatus
  ])

  return deriveIntegrationConnectionStatus({
    ...preflight,
    ...trackers,
    expectedPreflightContextKey,
    providerRuntimeContextKey
  })
}
