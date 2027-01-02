import {
  compareAppVersions,
  isValidAppVersion
} from '../../../../shared/app-lifecycle/identity/app-version'
import type { PersistedState } from '../../../../shared/mio-profiles/persisted-state-types'
import { sidebarPreviewActive } from '../../../../shared/settings/sidebar-sections-intro'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'

type SidebarIntro = GlobalSettings['sidebarSectionsIntro']

// First-run setup recommends Chat; saved profiles and servers keep the Terminal default.
export const NEW_PROFILE_AGENT_DEFAULT_SURFACE = 'chat' as const

export function nextSidebarSectionsIntro(
  saved: SidebarIntro,
  existingProfile: boolean,
  version = process.env.MIO_APP_VERSION
): SidebarIntro {
  if (saved === undefined && existingProfile) {
    return 'ready'
  }
  if (saved === 'ready' || saved === 'dismissed' || sidebarPreviewActive(saved)) {
    return saved
  }
  if (!version || !isValidAppVersion(version)) {
    return saved ?? 'new'
  }
  if (
    !saved ||
    typeof saved !== 'object' ||
    typeof saved.version !== 'string' ||
    !isValidAppVersion(saved.version)
  ) {
    return { version }
  }
  return compareAppVersions(version, saved.version) > 0 ? 'ready' : saved
}

export function withSidebarSectionsIntro(
  state: PersistedState,
  existingProfile: boolean,
  runtime: { loadNeedsSave: boolean }
): PersistedState {
  const saved = state.settings?.sidebarSectionsIntro
  const sidebarSectionsIntro = nextSidebarSectionsIntro(saved, existingProfile)
  if (saved === sidebarSectionsIntro) {
    return state
  }
  runtime.loadNeedsSave = true
  return { ...state, settings: { ...state.settings, sidebarSectionsIntro } }
}
