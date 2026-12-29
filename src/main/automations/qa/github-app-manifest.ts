export const MIO_QA_GITHUB_APP_MANIFEST = {
  name: 'Mio QA',
  url: 'https://qa.arookieofc.site',
  hook_attributes: {
    url: 'https://qa.arookieofc.site/github/app/webhook',
    active: true
  },
  redirect_url: 'https://qa.arookieofc.site/github/app/installed',
  setup_url: 'https://qa.arookieofc.site/github/app/installed',
  setup_on_update: true,
  public: false,
  request_oauth_on_install: false,
  default_permissions: {
    issues: 'write',
    metadata: 'read'
  },
  default_events: ['issue_comment', 'installation', 'installation_repositories']
} as const

export type GitHubAppManifestConfiguration = {
  id: number
  slug?: string
  webhookSecret: string
  pem: string
}

export async function exchangeGitHubAppManifestCode(
  code: string,
  fetchImpl: typeof fetch = fetch
): Promise<GitHubAppManifestConfiguration> {
  const response = await fetchImpl(
    `https://api.github.com/app-manifests/${encodeURIComponent(code)}/conversions`,
    {
      method: 'POST',
      headers: {
        accept: 'application/vnd.github+json',
        'content-type': 'application/json',
        'user-agent': 'Mio-QA'
      },
      body: '{}'
    }
  )
  const payload = (await response.json().catch(() => null)) as {
    id?: unknown
    slug?: unknown
    webhook_secret?: unknown
    pem?: unknown
  } | null
  if (
    !response.ok ||
    typeof payload?.id !== 'number' ||
    typeof payload.webhook_secret !== 'string' ||
    typeof payload.pem !== 'string'
  ) {
    throw new Error(`GitHub App manifest conversion failed (${response.status}).`)
  }
  return {
    id: payload.id,
    ...(typeof payload.slug === 'string' ? { slug: payload.slug } : {}),
    webhookSecret: payload.webhook_secret,
    pem: payload.pem
  }
}
import { randomUUID } from 'node:crypto'

export function githubAppManifestForm(state: string = randomUUID()): string {
  const manifest = escapeHtml(JSON.stringify(MIO_QA_GITHUB_APP_MANIFEST))
  const value = escapeHtml(state)
  return `<!doctype html><meta charset="utf-8"><title>Mio QA</title>
<form method="post" action="https://github.com/settings/apps/new">
<input type="hidden" name="manifest" value="${manifest}">
<input type="hidden" name="state" value="${value}">
<button type="submit">创建 Mio QA GitHub App</button>
</form>`
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}
