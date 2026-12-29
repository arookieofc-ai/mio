import {
  exchangeGitHubAppManifestCode,
  type GitHubAppManifestConfiguration
} from './github-app-manifest'

export async function completeGitHubAppCallback(
  code: string,
  setWebhookSecret: (secret: string) => void,
  onAppCreated?: (configuration: GitHubAppManifestConfiguration) => Promise<void>,
  fetchImpl: typeof fetch = fetch
) {
  const configuration = await exchangeGitHubAppManifestCode(code, fetchImpl)
  await onAppCreated?.(configuration)
  setWebhookSecret(configuration.webhookSecret)
  return configuration
}
