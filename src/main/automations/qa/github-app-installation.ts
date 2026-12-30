import type { ConnectorGitHubInstallation } from '../../../shared/connector-bot-github-contract'
import type { GitHubRepositoryIdentity } from '../../../shared/github/repositories/repository-identity'

const DEFAULT_INTERVAL_MS = 3_000
const DEFAULT_TIMEOUT_MS = 10 * 60_000
const GITHUB_INSTALL_PATH = /^\/apps\/[A-Za-z0-9][A-Za-z0-9-]*\/installations\/new\/?$/

export type GitHubQaInstallation = ConnectorGitHubInstallation

type GitHubQaStateSnapshot = {
  installUrl: string
  installations: readonly {
    installationId: string
    accountLogin: string
    repositories: readonly { fullName: string }[] | null
  }[]
}

export type GitHubQaAppInstallOptions = {
  readState: () => Promise<GitHubQaStateSnapshot>
  openExternal: (url: string) => Promise<void>
  /** Optional dedicated QA App URL. When absent, use the connector's Mio App URL from state. */
  installUrl?: string
  intervalMs?: number
  timeoutMs?: number
  now?: () => number
  wait?: (milliseconds: number, signal?: AbortSignal) => Promise<void>
}

export function repositoryFullName(repository: GitHubRepositoryIdentity): string {
  const host = repository.host?.trim().toLowerCase() || 'github.com'
  if (host !== 'github.com') {
    throw new Error(`GitHub App installation does not support ${host}.`)
  }
  const owner = repository.owner.trim()
  const repo = repository.repo.trim()
  if (!owner || !repo || owner.includes('/') || repo.includes('/')) {
    throw new Error('A GitHub repository must include an owner and repository name.')
  }
  return `${owner}/${repo}`
}

export function githubInstallationCoversRepository(
  installation: { repositories: readonly { fullName: string }[] | null },
  fullName: string
): boolean {
  return (
    installation.repositories === null ||
    installation.repositories.some(
      (repository) => repository.fullName.trim().toLowerCase() === fullName.trim().toLowerCase()
    )
  )
}

export function findGitHubQaInstallation<
  T extends {
    installationId: string
    accountLogin: string
    repositories: readonly { fullName: string }[] | null
  }
>(
  state: { installations: readonly T[] },
  repository: GitHubRepositoryIdentity | string
): T | undefined {
  const fullName =
    typeof repository === 'string' ? repository.trim() : repositoryFullName(repository)
  if (!fullName) {
    return undefined
  }
  return state.installations.find((installation) =>
    githubInstallationCoversRepository(installation, fullName)
  )
}

export function validateGitHubAppInstallUrl(value: string): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('GitHub App install URL is invalid.')
  }
  if (
    url.protocol !== 'https:' ||
    url.hostname.toLowerCase() !== 'github.com' ||
    !GITHUB_INSTALL_PATH.test(url.pathname)
  ) {
    throw new Error('GitHub App install URL must be a GitHub installations URL.')
  }
  return url.toString()
}

function defaultWait(milliseconds: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(signal.reason ?? new Error('GitHub App installation was cancelled.'))
  }
  return new Promise<void>((resolve, reject) => {
    const finish = (): void => {
      signal?.removeEventListener('abort', cancel)
      resolve()
    }
    const timer = setTimeout(finish, milliseconds)
    const cancel = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      reject(signal?.reason ?? new Error('GitHub App installation was cancelled.'))
    }
    signal?.addEventListener('abort', cancel, { once: true })
  })
}

export class GitHubQaAppInstaller {
  private readonly intervalMs: number
  private readonly timeoutMs: number
  private readonly now: () => number
  private readonly wait: (milliseconds: number, signal?: AbortSignal) => Promise<void>

  constructor(private readonly options: GitHubQaAppInstallOptions) {
    this.intervalMs = Math.max(100, options.intervalMs ?? DEFAULT_INTERVAL_MS)
    this.timeoutMs = Math.max(this.intervalMs, options.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    this.now = options.now ?? Date.now
    this.wait = options.wait ?? defaultWait
  }

  async ensureRepository(
    repository: GitHubRepositoryIdentity,
    signal?: AbortSignal
  ): Promise<GitHubQaInstallation> {
    const fullName = repositoryFullName(repository)
    const initial = await this.options.readState()
    const existing = findGitHubQaInstallation(initial, fullName)
    if (existing) {
      return toGitHubQaInstallation(existing)
    }
    if (signal?.aborted) {
      throw signal.reason ?? new Error('GitHub App installation was cancelled.')
    }
    const installUrl = validateGitHubAppInstallUrl(this.options.installUrl ?? initial.installUrl)
    await this.options.openExternal(installUrl)

    const deadline = this.now() + this.timeoutMs
    while (this.now() < deadline) {
      await this.wait(this.intervalMs, signal)
      const state = await this.options.readState()
      const installation = findGitHubQaInstallation(state, fullName)
      if (installation) {
        return toGitHubQaInstallation(installation)
      }
    }
    throw new Error(`GitHub App installation was not completed for ${fullName}.`)
  }
}

function toGitHubQaInstallation(installation: {
  installationId: string
  accountLogin: string
  repositories: readonly { fullName: string }[] | null
}): GitHubQaInstallation {
  return {
    installationId: installation.installationId,
    accountLogin: installation.accountLogin,
    repositories:
      installation.repositories?.map((repository) => ({ fullName: repository.fullName })) ?? null
  }
}
