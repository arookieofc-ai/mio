import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  getRuntimeEnvironmentRevision,
  onRuntimeEnvironmentRevisionsPublished
} from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { runtimeHostConnectionStateForEntry } from '@/runtime/hosts/connections/runtime-host-connection-state'
import { useAppStateValue } from '@/store/retained-views/app-state-view'
import { useRuntimeHostStatusSelector } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import type { Translate } from '@/i18n/use-translate'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { isConnectedRuntimeHostState } from '../../../../../shared/remote-runtime/host-status/runtime-host-connection-state'
import { getLocalExecutionHostLabel } from '../../../../../shared/execution-host/execution-host'
import { errorMessage } from '../../../../../shared/errors/error-message'
import type { HostNotificationSettings } from '../../../../../shared/notifications/notification-settings-types'
import {
  readHostOwnedSetting,
  resolveHostOwnedSetting,
  type HostOwnedSettingKey,
  type HostOwnedSettings
} from '../../../../../shared/settings/host-owned-settings'

/** `unsupported`: an older host that neither reports nor accepts the setting. */
export type HostSetting<V> =
  | { state: 'loading' }
  | { state: 'unsupported' }
  | { state: 'error' }
  | { state: 'ready'; value: V }

/** What settings.get/update answer with: this host's client-visible settings. */
export type HostSettingsReply = Partial<GlobalSettings> & {
  hostNotifications?: Partial<HostNotificationSettings>
}

type HostSettings = { settings: HostSettingsReply }

const HOST_SETTINGS_TIMEOUT_MS = 15_000
// Rows of one pane mount together; they share one settings.get per host.
const inFlightReads = new Map<string, Promise<HostSettings>>()

function readHostSettings(environmentId: string, connectionEpoch?: string): Promise<HostSettings> {
  const pairingRevision = getRuntimeEnvironmentRevision(environmentId)
  const key = `${environmentId}@${pairingRevision ?? ''}${connectionEpoch ? `/${connectionEpoch}` : ''}`
  const pending = inFlightReads.get(key)
  if (pending) {
    return pending
  }
  const read = callRuntimeRpc<HostSettings>(
    { kind: 'environment', environmentId },
    'settings.get',
    undefined,
    {
      timeoutMs: HOST_SETTINGS_TIMEOUT_MS,
      expectedEnvironmentPairingRevision: pairingRevision
    }
  ).finally(() => {
    if (inFlightReads.get(key) === read) {
      inFlightReads.delete(key)
    }
  })
  inFlightReads.set(key, read)
  return read
}

/** Reads one value from a server's settings and writes updates back. `read` must be stable and
 *  returns undefined for an older host; settings.update is strict, so such a host would refuse the write. */
export function useServerSettingValue<T>(args: {
  environmentId: string | null
  connectionEpoch?: string
  read: (settings: HostSettingsReply) => T | undefined
  updateFailedMessage: string
}): {
  setting: HostSetting<T>
  /** `shown` displays at once, so a second edit builds on it (list rows derive the next value). */
  update: (updates: Record<string, unknown>, shown?: T, onFailure?: () => void) => Promise<void>
  retry: () => void
} {
  const { environmentId, connectionEpoch, read, updateFailedMessage } = args
  const pairingRevision = useSyncExternalStore(
    onRuntimeEnvironmentRevisionsPublished,
    () => (environmentId ? getRuntimeEnvironmentRevision(environmentId) : undefined),
    () => (environmentId ? getRuntimeEnvironmentRevision(environmentId) : undefined)
  )
  const ownerKey = environmentId
    ? `${environmentId}@${pairingRevision ?? ''}${connectionEpoch ? `/${connectionEpoch}` : ''}`
    : null
  const [remote, setRemote] = useState<{ ownerKey: string; setting: HostSetting<T> } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const hostConnected = useRuntimeHostStatusSelector(environmentId, (entry) =>
    environmentId ? isConnectedRuntimeHostState(runtimeHostConnectionStateForEntry(entry)) : false
  )
  // A slower reply to an earlier write, or one from the previous host, must not undo a later state.
  const generation = useRef(0)
  const settle = useCallback(
    (owner: string, settings: HostSettingsReply): void => {
      const value = read(settings)
      setRemote({
        ownerKey: owner,
        setting: value === undefined ? { state: 'unsupported' } : { state: 'ready', value }
      })
    },
    [read]
  )
  const retry = useCallback(() => {
    if (!ownerKey) {
      return
    }
    setRemote((prev) =>
      prev?.ownerKey === ownerKey && prev.setting.state === 'error' ? null : prev
    )
    setAttempt((count) => count + 1)
  }, [ownerKey])

  useEffect(() => {
    if (!environmentId || !ownerKey) {
      return
    }
    let current = true
    const loaded = ++generation.current
    void readHostSettings(environmentId, connectionEpoch).then(
      (result) => {
        if (current && loaded === generation.current) {
          settle(ownerKey, result.settings)
        }
      },
      (error: unknown) => {
        console.error('Failed to load host settings:', error)
        if (current && loaded === generation.current) {
          setRemote((prev) =>
            prev?.ownerKey === ownerKey && prev.setting.state === 'ready'
              ? prev
              : { ownerKey, setting: { state: 'error' } }
          )
        }
      }
    )
    return () => {
      current = false
    }
  }, [environmentId, connectionEpoch, ownerKey, settle, attempt, hostConnected])

  return {
    setting:
      environmentId && ownerKey && remote?.ownerKey === ownerKey
        ? remote.setting
        : { state: 'loading' },
    retry,
    update: async (updates, shown, onFailure) => {
      if (!environmentId || !ownerKey) {
        return
      }
      const written = ++generation.current
      if (shown !== undefined) {
        setRemote({ ownerKey, setting: { state: 'ready', value: shown } })
      }
      try {
        const result = await callRuntimeRpc<HostSettings>(
          { kind: 'environment', environmentId },
          'settings.update',
          updates,
          {
            timeoutMs: HOST_SETTINGS_TIMEOUT_MS,
            expectedEnvironmentPairingRevision: pairingRevision
          }
        )
        if (written === generation.current) {
          settle(ownerKey, result.settings)
        }
      } catch (error) {
        // Text rows write per keystroke; one toast per host.
        toast.error(updateFailedMessage, {
          id: `host-setting:${environmentId}`,
          description: errorMessage(error)
        })
        if (written === generation.current) {
          onFailure?.()
        }
        // Put back what the host really has, unless a later edit took over.
        void readHostSettings(environmentId, connectionEpoch).then(
          (result) => {
            if (written === generation.current) {
              settle(ownerKey, result.settings)
            }
          },
          () => {}
        )
      }
    }
  }
}

/** The picked host's name, or this computer's. */
export function useSettingsHostLabel(owner: RuntimeClientTarget): string {
  const environmentId = owner.kind === 'environment' ? owner.environmentId : null
  const hostName = useAppStateValue((state) =>
    environmentId
      ? state.runtimeEnvironments.find((entry) => entry.id === environmentId)?.name
      : null
  )
  return hostName ?? getLocalExecutionHostLabel()
}

/** Reads and writes one setting on the host that owns it: this app's settings, or a server's. */
export function useHostSetting<K extends HostOwnedSettingKey>(args: {
  owner: RuntimeClientTarget
  settingKey: K
  /** This app's own settings, used when the owner is this app. */
  localSettings: Partial<GlobalSettings>
  updateLocalSettings: (updates: Partial<GlobalSettings>) => Promise<void> | void
  updateFailedMessage: string
}): {
  setting: HostSetting<HostOwnedSettings[K]>
  update: (value: HostOwnedSettings[K]) => Promise<void>
} {
  const { owner, settingKey, localSettings, updateLocalSettings, updateFailedMessage } = args
  const environmentId = owner.kind === 'environment' ? owner.environmentId : null
  const read = useCallback(
    (settings: HostSettingsReply) => readHostOwnedSetting(settings, settingKey),
    [settingKey]
  )
  const remote = useServerSettingValue({ environmentId, read, updateFailedMessage })

  if (!environmentId) {
    return {
      setting: { state: 'ready', value: resolveHostOwnedSetting(localSettings, settingKey) },
      update: async (value) => {
        try {
          await updateLocalSettings({ [settingKey]: value })
        } catch (error) {
          toast.error(updateFailedMessage, { description: errorMessage(error) })
        }
      }
    }
  }
  return {
    setting: remote.setting,
    update: (value) => remote.update({ [settingKey]: value }, value)
  }
}

export function getHostSettingUnsupportedNote(host: string, t: Translate): string {
  return t(
    'components.settings.hostScope.updateHostToChange',
    'Update Mio on {{host}} to change this setting there.',
    { host }
  )
}

export function getHostSettingUpdateFailedMessage(host: string, t: Translate): string {
  return t(
    'components.settings.hostScope.updateFailed',
    "Couldn't update the setting on {{host}}.",
    { host }
  )
}
