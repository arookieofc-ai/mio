import { deferredRpc } from '../transport/rpc/rpc-operation'
import type { RpcCompatibleReader } from '../transport/rpc/rpc-operation-contract'
import { settingsResult, settingsMember } from './mobile-settings-projection'

// Keep settings opaque because callers retain fields without validating their shapes.
const settingsReader: RpcCompatibleReader<unknown, 'settings-member', unknown> = (raw) =>
  settingsResult('settings-member', settingsMember(raw))

const optionalSettingsReader: RpcCompatibleReader<unknown, 'optional-settings-member', unknown> = (
  raw
) => settingsResult('optional-settings-member', raw == null ? undefined : settingsMember(raw))

/** Submit, task hydration/create and home providers: a null result throws the settings read. */
export const settingsRead = deferredRpc.successOrSkip({
  name: 'settings.member-or-skip',
  method: 'settings.get',
  read: settingsReader
})

/** Workspace context, history resume and repo metadata: a null result reads as absent settings. */
export const optionalSettingsRead = deferredRpc.successOrSkip({
  name: 'settings.optional-member-or-skip',
  method: 'settings.get',
  read: optionalSettingsReader
})
