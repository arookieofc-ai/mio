import { isTauriLocalRuntimeEnvironmentId } from '../../tauri-runtime-startup'
import { requireActiveEnvironmentOrNull } from '../../runtime/client/web-runtime-session'

/**
 * WSL host and move methods exist only on the local Windows miod a Tauri
 * desktop owns; a call while another environment is active must not reach it.
 */
export function requireTauriLocalEnvironment(): void {
  const environment = requireActiveEnvironmentOrNull()
  if (!environment || !isTauriLocalRuntimeEnvironmentId(environment.id)) {
    throw new Error('WSL host operations require the local Tauri runtime.')
  }
}
