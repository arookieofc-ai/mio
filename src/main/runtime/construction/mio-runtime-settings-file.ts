import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type { SettingsFileStatus } from '../../../shared/settings/settings-file/settings-file-types'
import {
  onSettingsFileApplied,
  onSettingsFileStatusChanged,
  readSettingsFileStatus,
  settingsFileFor
} from '../../settings-file/settings-file-startup'
import { MioRuntimeWithRelayHostNotices } from './mio-runtime-relay-host-notices'

export abstract class MioRuntimeWithSettingsFile extends MioRuntimeWithRelayHostNotices {
  constructor(...args: ConstructorParameters<typeof MioRuntimeWithRelayHostNotices>) {
    super(...args)
    // A file edit lands between requests: run its live effects and publish its status without a row.
    onSettingsFileApplied(this.store, async (change) => {
      await this.applyClientSettingsExternalChange(change)
      // Values can change while the status text stays the same; the window still re-reads.
      const status = await this.getClientSettingsFileStatus()
      if (status) {
        this.emitClientEvent({ type: 'settingsFileStatusChanged', status })
      }
    })
    onSettingsFileStatusChanged(this.store, (status) =>
      this.emitClientEvent({ type: 'settingsFileStatusChanged', status })
    )
  }

  /** Desktop only: read/ensure settings.json for this host's settings window. */
  async getClientSettingsFileStatus(args?: {
    create?: boolean
  }): Promise<SettingsFileStatus | null> {
    return this.store ? readSettingsFileStatus(this.store, args) : null
  }

  /** Desktop only: portable desktop settings, which this window otherwise keeps in localStorage. */
  getClientPortableSettings() {
    return settingsFileFor(this.store) ? this.clientSettings.getPortable() : null
  }

  updateClientPortableSettings(updates: Partial<GlobalSettings>) {
    return settingsFileFor(this.store) ? this.clientSettings.updatePortable(updates) : null
  }

  /** Run the follow-ups a settings.json edit skipped by writing straight to the profile. */
  applyClientSettingsExternalChange(change: {
    updates: Partial<GlobalSettings>
    before: GlobalSettings
    result: GlobalSettings
  }): Promise<void> {
    return this.clientSettings.applyExternalChange(change)
  }
}
