import type { DatabaseSync } from 'node:sqlite'

export type QaGitHubInstallation = {
  installationId: string
  accountLogin?: string
  accountType?: string
  repositories: string[]
  suspended: boolean
}

export class GitHubAppInstallationRegistry {
  constructor(private readonly db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS qa_github_installations (
        installation_id TEXT PRIMARY KEY,
        account_login TEXT,
        account_type TEXT,
        repositories TEXT NOT NULL DEFAULT '[]',
        suspended INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );
    `)
  }

  register(installation: QaGitHubInstallation) {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO qa_github_installations
         (installation_id,account_login,account_type,repositories,suspended,updated_at)
         VALUES(?,?,?,?,?,?)`
      )
      .run(
        installation.installationId,
        installation.accountLogin ?? null,
        installation.accountType ?? null,
        JSON.stringify(
          Array.from(new Set(installation.repositories.map((repo) => repo.toLowerCase())))
        ),
        installation.suspended ? 1 : 0,
        Date.now()
      )
  }

  list(): QaGitHubInstallation[] {
    return this.db
      .prepare(
        `SELECT installation_id,account_login,account_type,repositories,suspended
         FROM qa_github_installations ORDER BY updated_at`
      )
      .all()
      .map((row) => ({
        installationId: String(row.installation_id),
        ...(row.account_login ? { accountLogin: String(row.account_login) } : {}),
        ...(row.account_type ? { accountType: String(row.account_type) } : {}),
        repositories: parseRepositories(row.repositories),
        suspended: Number(row.suspended) !== 0
      }))
  }

  applyEvent(event: string | undefined, body: Buffer) {
    if (event !== 'installation' && event !== 'installation_repositories') {
      return
    }
    const payload = JSON.parse(body.toString('utf8')) as InstallationPayload
    const id = payload.installation?.id
    if (id === undefined) {
      return
    }
    const installationId = String(id)
    const current = this.list().find((item) => item.installationId === installationId)
    if (event === 'installation' && payload.action === 'deleted') {
      this.db
        .prepare('DELETE FROM qa_github_installations WHERE installation_id=?')
        .run(installationId)
      return
    }
    if (event === 'installation' && payload.action === 'suspend') {
      if (current) {
        this.register({ ...current, suspended: true })
      }
      return
    }
    if (event === 'installation' && payload.action === 'unsuspend') {
      if (current) {
        this.register({ ...current, suspended: false })
      }
      return
    }
    const added =
      payload.repositories_added?.flatMap((repo) => (repo.full_name ? [repo.full_name] : [])) ?? []
    const removed = new Set(
      payload.repositories_removed?.flatMap((repo) =>
        repo.full_name ? [repo.full_name.toLowerCase()] : []
      ) ?? []
    )
    const repositories =
      payload.installation?.repository_selection === 'all'
        ? ['*']
        : (event === 'installation' && payload.installation?.repositories
            ? payload.installation.repositories.flatMap((repo) =>
                repo.full_name ? [repo.full_name] : []
              )
            : [...(current?.repositories ?? []), ...added]
          ).filter((repo) => repo === '*' || !removed.has(repo.toLowerCase()))
    this.register({
      installationId,
      accountLogin: payload.installation?.account?.login ?? current?.accountLogin,
      accountType: payload.installation?.account?.type ?? current?.accountType,
      repositories,
      suspended: Boolean(payload.installation?.suspended_at) || current?.suspended === true
    })
  }

  allows(installationId: string | undefined, repository: string): boolean {
    if (!installationId) {
      return false
    }
    const installation = this.list().find((item) => item.installationId === installationId)
    return Boolean(
      installation &&
      !installation.suspended &&
      (installation.repositories.includes('*') ||
        installation.repositories.includes(repository.toLowerCase()))
    )
  }

  authorizeComment(installationId: string | undefined, repository: string): boolean {
    if (!installationId) {
      return false
    }
    return this.allows(installationId, repository)
  }
}

type InstallationPayload = {
  action?: string
  installation?: {
    id?: number | string
    account?: { login?: string; type?: string }
    repositories?: { full_name?: string }[]
    repository_selection?: 'all' | 'selected'
    suspended_at?: string | null
  }
  repositories_added?: { full_name?: string }[]
  repositories_removed?: { full_name?: string }[]
}

function parseRepositories(value: unknown): string[] {
  try {
    const parsed = JSON.parse(String(value))
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}
