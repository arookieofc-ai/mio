import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'
import type { GitHubAppManifestConfiguration } from './github-app-manifest'
import type { QaEffects } from './qa-engine'
import { QaEngine } from './qa-engine'
import type { QaRule, QaView } from '../../../shared/automations/qa-workflow'
import {
  GitHubQaWebhookReceiver,
  qaEngineWebhookSink,
  type QaWebhookRun
} from './github-webhook-receiver'
import { WorkflowStore, type WorkflowEventBus } from './workflow-events'

export type QaServiceOptions = {
  userDataPath: string
  effects: QaEffects
  webhookSecret?: string
  appWebhookSecret?: string
  /** Secret used only to keep the callback endpoint reachable before the App is created. */
  bootstrapSecret?: string
  appConfigFile?: string
  qaDatabaseFile?: string
  webhookStateFile?: string
  webhookHost?: string
  webhookPort?: number
  /** Replace the local event bus with a durable MQ adapter in a later stage. */
  bus?: WorkflowEventBus
  onAppCreated?: (configuration: GitHubAppManifestConfiguration) => Promise<void>
}

export type QaService = {
  engine: QaEngine
  receiver: GitHubQaWebhookReceiver | null
  start(): Promise<{ host: string; port: number } | null>
  stop(): Promise<void>
  registerRun(run: QaWebhookRun): void
  configure(automationId: string, workspaceId: string, rule?: QaRule): void
  view(automationId: string, workspaceId: string): QaView
}

type SavedAppConfiguration = { webhookSecret?: unknown }

export async function createQaService(options: QaServiceOptions): Promise<QaService> {
  const appConfigFile = options.appConfigFile ?? join(options.userDataPath, 'qa-github-app.json')
  const saved = await readSavedAppConfiguration(appConfigFile)
  const appWebhookSecret =
    options.appWebhookSecret ??
    (typeof saved?.webhookSecret === 'string' ? saved.webhookSecret : options.bootstrapSecret)
  // A bootstrap secret only protects the local callback until GitHub returns the App secret.
  // The returned App secret replaces it in the persisted configuration.
  const webhookSecret = options.webhookSecret ?? appWebhookSecret ?? randomBytes(32).toString('hex')
  const store = new WorkflowStore(
    options.qaDatabaseFile ?? join(options.userDataPath, 'qa-workflows.sqlite')
  )
  const engine = new QaEngine(store, options.effects, options.bus)
  const receiver = webhookSecret
    ? new GitHubQaWebhookReceiver({
        secret: webhookSecret,
        appSecret: appWebhookSecret,
        stateFile:
          options.webhookStateFile ?? join(options.userDataPath, 'qa-github-webhook.sqlite'),
        sink: async (feedback) => {
          await qaEngineWebhookSink(engine)(feedback)
        },
        host: options.webhookHost,
        port: options.webhookPort,
        onAppCreated: async (configuration) => {
          await mkdir(dirname(appConfigFile), { recursive: true })
          await writeFile(appConfigFile, JSON.stringify(configuration), {
            encoding: 'utf8',
            mode: 0o600
          })
          await options.onAppCreated?.(configuration)
        }
      })
    : null
  let stopped = false
  return {
    engine,
    receiver,
    async start() {
      if (stopped) {
        throw new Error('QA service is stopped.')
      }
      await engine.recover()
      return receiver?.start() ?? null
    },
    async stop() {
      if (stopped) {
        return
      }
      stopped = true
      await receiver?.stop()
      await engine.close()
    },
    registerRun(run) {
      receiver?.registerRun(run)
    },
    configure(automationId, workspaceId, rule) {
      store.configure(automationId, workspaceId, rule)
    },
    view(automationId, workspaceId) {
      const rule = store.rule(automationId, workspaceId)
      const run = store.latest(automationId, workspaceId)
      return {
        cwd: rule?.cwd ?? '',
        ...(rule ? { rule } : {}),
        ...(run ? { run, history: store.history(run.id) } : { history: [] })
      }
    }
  }
}

async function readSavedAppConfiguration(path: string): Promise<SavedAppConfiguration | null> {
  try {
    const value: unknown = JSON.parse(await readFile(path, 'utf8'))
    return isSavedAppConfiguration(value) ? value : null
  } catch {
    return null
  }
}

function isSavedAppConfiguration(value: unknown): value is SavedAppConfiguration {
  return (
    typeof value === 'object' &&
    value !== null &&
    (!('webhookSecret' in value) || typeof value.webhookSecret === 'string')
  )
}
