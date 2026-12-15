export const HOST_OWNED_INTEGRATIONS = ['linear', 'jira', 'bitbucket'] as const
export type HostOwnedIntegration = (typeof HOST_OWNED_INTEGRATIONS)[number]

export function hostAcceptsIntegrationWrite(
  settings: Readonly<Record<string, unknown>>,
  integration: HostOwnedIntegration
): boolean {
  const writes = settings.hostSettingWrites
  return Array.isArray(writes) && writes.includes(integration)
}
