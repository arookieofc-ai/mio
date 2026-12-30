import type { IncomingMessage, ServerResponse } from 'node:http'
import { completeGitHubAppCallback } from './github-app-callback'
import type { GitHubAppCallbackStateStore } from './github-app-callback-state'
import { githubAppManifestForm, type GitHubAppManifestConfiguration } from './github-app-manifest'
import { respondGitHubWebhook } from './github-webhook-http'

export async function handleGitHubAppManifestRequest(
  req: IncomingMessage,
  res: ServerResponse,
  options: {
    createPath: string
    installedPath: string
    states: GitHubAppCallbackStateStore
    setAppSecret: (secret: string) => void
    onAppCreated?: (configuration: GitHubAppManifestConfiguration) => Promise<void>
    onAppInstalled?: (installationId: string) => void
  }
): Promise<boolean> {
  if (req.method !== 'GET') {
    return false
  }
  const url = new URL(req.url ?? '/', 'http://127.0.0.1')
  if (url.pathname === options.createPath) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(githubAppManifestForm(options.states.issue()))
    return true
  }
  if (url.pathname !== options.installedPath) {
    return false
  }
  const code = url.searchParams.get('code')
  if (!code) {
    respondGitHubWebhook(res, 200, { installed: true })
    return true
  }
  const state = url.searchParams.get('state')
  if (!state || !options.states.consume(state)) {
    respondGitHubWebhook(res, 400, { error: 'invalid_state' })
    return true
  }
  try {
    const configuration = await completeGitHubAppCallback(
      code,
      options.setAppSecret,
      options.onAppCreated
    )
    const installationId = url.searchParams.get('installation_id')
    if (installationId) {
      options.onAppInstalled?.(installationId)
    }
    respondGitHubWebhook(res, 200, { installed: true, appId: configuration.id })
  } catch (error) {
    respondGitHubWebhook(res, 502, {
      error: error instanceof Error ? error.message : String(error)
    })
  }
  return true
}
