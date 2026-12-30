import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'

export function resolveMioVersion(): string {
  try {
    return getAppEnvironment().getVersion() || process.env.npm_package_version || 'unknown'
  } catch {
    return process.env.npm_package_version ?? 'unknown'
  }
}
