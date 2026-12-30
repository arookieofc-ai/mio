import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import SyncDatabase from '../../sqlite/sync-database'
import type { QaEngine } from './qa-engine'
import { GitHubAppInstallationRegistry } from './github-app-installations'
import { persistQaComment } from './github-webhook-comment'
import { handleGitHubAppManifestRequest } from './github-app-callback-handler'
import type { GitHubAppManifestConfiguration } from './github-app-manifest'
import { GitHubAppCallbackStateStore } from './github-app-callback-state'
import { qaWebhookRunRegistered } from './github-webhook-run'
import {
  githubWebhookHeader,
  readGitHubWebhookBody,
  respondGitHubWebhook,
  verifyGitHubWebhookSignature
} from './github-webhook-http'
import type { QaDatabase } from './qa-sqlite'
const QA_MARKER = /^<!--\s*orca-qa:([^:\s]+):([0-9a-f]{7,64})\s*-->$/i
export type QaWebhookRun = {
  runId: string
  owner: string
  repo: string
  issueNumber: number
  marker: string
}
export type QaWebhookFeedback = {
  deliveryId: string
  runId: string
  owner: string
  repo: string
  issueNumber: number
  author: string
  body: string
  url: string
}
export type GitHubQaWebhookReceiverOptions = {
  secret: string
  appSecret?: string
  stateFile: string
  sink: (feedback: QaWebhookFeedback) => Promise<void>
  host?: string
  port?: number
  appWebhookPath?: string
  appInstalledPath?: string
  appCreatePath?: string
  onAppCreated?: (configuration: GitHubAppManifestConfiguration) => Promise<void>
  onAppInstalled?: (installationId: string) => void
}
export function qaEngineWebhookSink(engine: Pick<QaEngine, 'acceptWebhookFeedback'>) {
  return (feedback: QaWebhookFeedback) => engine.acceptWebhookFeedback(feedback)
}
type ParsedComment = {
  deliveryId: string
  installationId?: string
  run: QaWebhookRun
  feedback: QaWebhookFeedback
}

function parseComment(body: Buffer, deliveryId: string): ParsedComment | null {
  const payload: {
    action?: string
    repository?: { full_name?: string; owner?: { login?: string }; name?: string }
    issue?: {
      number?: number
      body?: string | null
      html_url?: string
      pull_request?: unknown
    }
    comment?: { body?: string | null; html_url?: string }
    sender?: { login?: string; type?: string }
    installation?: { id?: number | string }
  } = JSON.parse(body.toString('utf8'))
  const issue = payload.issue
  if (
    payload.action !== 'created' ||
    issue?.pull_request ||
    !payload.repository?.full_name ||
    !issue?.number ||
    !issue.body ||
    !payload.comment?.body?.trim()
  ) {
    return null
  }
  const markerLine = issue.body
    .split('\n')
    .map((line) => line.trim())
    .find((line) => QA_MARKER.test(line))
  const marker = markerLine ? QA_MARKER.exec(markerLine) : null
  if (!marker) {
    return null
  }
  const author = payload.sender?.login?.trim()
  if (!author || payload.sender?.type === 'Bot' || author.endsWith('[bot]')) {
    return null
  }
  const [owner, repo] = payload.repository.full_name.split('/', 2)
  if (!owner || !repo) {
    return null
  }
  const run = {
    runId: marker[1],
    owner,
    repo,
    issueNumber: issue.number,
    marker: marker[0]
  }
  return {
    deliveryId,
    installationId:
      payload.installation?.id === undefined ? undefined : String(payload.installation.id),
    run,
    feedback: {
      deliveryId,
      runId: run.runId,
      owner,
      repo,
      issueNumber: run.issueNumber,
      author,
      body: payload.comment.body.trim().slice(0, 8000),
      url: payload.comment.html_url ?? `${issue.html_url ?? ''}#issuecomment-${deliveryId}`
    }
  }
}

export class GitHubQaWebhookReceiver {
  private readonly db: QaDatabase
  private readonly installations: GitHubAppInstallationRegistry
  private appSecret: string
  private server: Server | null = null
  private readonly appManifestStates: GitHubAppCallbackStateStore

  constructor(private readonly options: GitHubQaWebhookReceiverOptions) {
    if (!options.secret) {
      throw new Error('Webhook secret is required')
    }
    this.appSecret = options.appSecret ?? options.secret
    this.db = new SyncDatabase(options.stateFile)
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS qa_webhook_runs (
        run_id TEXT PRIMARY KEY, owner TEXT NOT NULL, repo TEXT NOT NULL,
        issue_number INTEGER NOT NULL, marker TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS qa_webhook_deliveries (
        delivery_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, owner TEXT NOT NULL,
        repo TEXT NOT NULL, issue_number INTEGER NOT NULL, author TEXT NOT NULL,
        body TEXT NOT NULL, url TEXT NOT NULL, processed INTEGER NOT NULL DEFAULT 0,
        received_at INTEGER NOT NULL
      );
    `)
    this.appManifestStates = new GitHubAppCallbackStateStore(undefined, this.db)
    this.installations = new GitHubAppInstallationRegistry(this.db)
  }

  registerRun(run: QaWebhookRun) {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO qa_webhook_runs(run_id,owner,repo,issue_number,marker)
         VALUES(?,?,?,?,?)`
      )
      .run(run.runId, run.owner, run.repo, run.issueNumber, run.marker)
  }

  listFeedback(): QaWebhookFeedback[] {
    return this.db
      .prepare(
        `SELECT delivery_id,run_id,owner,repo,issue_number,author,body,url
         FROM qa_webhook_deliveries ORDER BY received_at`
      )
      .all()
      .map((row) => ({
        deliveryId: String(row.delivery_id),
        runId: String(row.run_id),
        owner: String(row.owner),
        repo: String(row.repo),
        issueNumber: Number(row.issue_number),
        author: String(row.author),
        body: String(row.body),
        url: String(row.url)
      }))
  }

  async start(): Promise<{ host: string; port: number }> {
    if (this.server) {
      const address = this.server.address()
      if (!address || typeof address === 'string') {
        throw new Error('Webhook server is unavailable')
      }
      return { host: this.options.host ?? '127.0.0.1', port: address.port }
    }
    this.server = createServer((req, res) => void this.handle(req, res))
    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject)
      this.server!.listen(this.options.port ?? 0, this.options.host ?? '127.0.0.1', () => resolve())
    })
    const address = this.server.address()
    if (!address || typeof address === 'string') {
      throw new Error('Webhook server did not bind')
    }
    return { host: this.options.host ?? '127.0.0.1', port: address.port }
  }

  async stop() {
    const server = this.server
    this.server = null
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
    this.db.close()
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
    const appPath = this.options.appWebhookPath ?? '/github/app/webhook'
    const installedPath = this.options.appInstalledPath ?? '/github/app/installed'
    const createPath = this.options.appCreatePath ?? '/github/app/create'
    if (
      await handleGitHubAppManifestRequest(req, res, {
        createPath,
        installedPath,
        states: this.appManifestStates,
        setAppSecret: (secret) => {
          this.appSecret = secret
        },
        onAppCreated: this.options.onAppCreated,
        onAppInstalled: (installationId) => {
          this.installations.register({
            installationId,
            // The callback only carries the installation id. Wait for GitHub's
            // installation event before authorizing repository comments.
            repositories: [],
            suspended: false
          })
          this.options.onAppInstalled?.(installationId)
        }
      })
    ) {
      return
    }
    if (req.method !== 'POST' || (path !== '/qa/github/webhook' && path !== appPath)) {
      respondGitHubWebhook(res, 404, { error: 'not_found' })
      return
    }
    const deliveryId = githubWebhookHeader(req, 'x-github-delivery')
    if (!deliveryId) {
      respondGitHubWebhook(res, 400, { error: 'missing_delivery_id' })
      return
    }
    let body: Buffer
    try {
      body = await readGitHubWebhookBody(req)
    } catch (error) {
      respondGitHubWebhook(res, 413, {
        error: error instanceof Error ? error.message : String(error)
      })
      return
    }
    const appWebhook = path === appPath
    const secret = appWebhook ? this.appSecret : this.options.secret
    if (
      !verifyGitHubWebhookSignature(body, githubWebhookHeader(req, 'x-hub-signature-256'), secret)
    ) {
      respondGitHubWebhook(res, 401, { error: 'invalid_signature' })
      return
    }
    const event = githubWebhookHeader(req, 'x-github-event')
    if (appWebhook && event !== 'issue_comment') {
      try {
        this.installations.applyEvent(event, body)
      } catch {
        respondGitHubWebhook(res, 400, { error: 'invalid_json' })
        return
      }
      respondGitHubWebhook(res, 202, { accepted: true, event })
      return
    }
    if (event !== 'issue_comment') {
      respondGitHubWebhook(res, 202, { accepted: false, reason: 'event_ignored' })
      return
    }
    let parsed: ParsedComment | null
    try {
      parsed = parseComment(body, deliveryId)
    } catch {
      respondGitHubWebhook(res, 400, { error: 'invalid_json' })
      return
    }
    if (!parsed) {
      respondGitHubWebhook(res, 202, { accepted: false, reason: 'payload_ignored' })
      return
    }
    if (
      appWebhook &&
      !this.installations.authorizeComment(
        parsed.installationId,
        `${parsed.run.owner}/${parsed.run.repo}`
      )
    ) {
      respondGitHubWebhook(res, 202, { accepted: false, reason: 'installation_not_authorized' })
      return
    }
    if (!qaWebhookRunRegistered(this.db, parsed.run)) {
      respondGitHubWebhook(res, 202, { accepted: false, reason: 'run_not_registered' })
      return
    }
    await persistQaComment(this.db, this.options.sink, parsed, respondGitHubWebhook, res)
  }
}
