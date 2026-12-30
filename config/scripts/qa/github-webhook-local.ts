import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { QaEngine, type QaEffects } from '../../../src/main/automations/qa/qa-engine'
import { WorkflowStore } from '../../../src/main/automations/qa/workflow-events'
import {
  GitHubQaWebhookReceiver,
  qaEngineWebhookSink
} from '../../../src/main/automations/qa/github-webhook-receiver'

const legacySecret = process.env.QA_WEBHOOK_SECRET
const appConfigFile =
  process.env.QA_GITHUB_APP_CONFIG ??
  join(process.env.APPDATA ?? process.env.HOME ?? '.', 'Mio', 'qa-github-app.json')
let appSecret = process.env.QA_GITHUB_APP_WEBHOOK_SECRET ?? legacySecret
const runId = process.env.QA_WEBHOOK_RUN_ID
const owner = process.env.QA_WEBHOOK_OWNER
const repo = process.env.QA_WEBHOOK_REPO
const issueNumber = Number(process.env.QA_WEBHOOK_ISSUE)
const stateFile = process.env.QA_WEBHOOK_STATE ?? '.cache/qa-github-webhook.sqlite'
const qaDb = process.env.QA_WEBHOOK_QA_DB ?? '.cache/qa-github-qa.sqlite'
const sha = process.env.QA_WEBHOOK_SHA ?? '0000000000000000000000000000000000000001'
const webhookPort = Number(process.env.QA_WEBHOOK_PORT)
const webhookHost = process.env.QA_WEBHOOK_HOST

try {
  const saved: unknown = JSON.parse(await readFile(appConfigFile, 'utf8'))
  if (
    !process.env.QA_GITHUB_APP_WEBHOOK_SECRET &&
    typeof saved === 'object' &&
    saved !== null &&
    'webhookSecret' in saved &&
    typeof saved.webhookSecret === 'string'
  ) {
    appSecret = saved.webhookSecret
  }
} catch {
  // The first run has no App configuration yet.
}

const secret = legacySecret ?? appSecret
if (!secret || !runId || !owner || !repo || !Number.isInteger(issueNumber)) {
  throw new Error(
    'Set QA_WEBHOOK_RUN_ID, QA_WEBHOOK_OWNER, QA_WEBHOOK_REPO, QA_WEBHOOK_ISSUE and a webhook secret.'
  )
}

await mkdir(dirname(stateFile), { recursive: true })
await mkdir(dirname(qaDb), { recursive: true })
const store = new WorkflowStore(qaDb)
const ticket = {
  number: issueNumber,
  url: `https://github.com/${owner}/${repo}/issues/${issueNumber}`
}
const effects: QaEffects = {
  async test() {
    return { passed: true, sha, output: 'Exit 0' }
  },
  async verify() {},
  async submit() {
    return ticket
  },
  async inspect() {
    return { ticket, feedback: [], closed: false }
  },
  async summarize(feedback) {
    return feedback.map((item) => `• ${item.body}`).join('\n')
  }
}
const engine = new QaEngine(store, effects)
if (!store.get(runId)) {
  engine.start({
    id: runId,
    automationId: 'github-webhook-live',
    workspaceId: 'github-webhook-live',
    title: 'GitHub Webhook 本地联调',
    rule: {
      cwd: process.cwd(),
      command: 'true',
      ai: false,
      project: { provider: 'github', host: 'github.com', owner, repo }
    }
  })
  await engine.drain()
}
const run = store.get(runId)
if (!run?.ticket || run.ticket.number !== issueNumber) {
  throw new Error('QA Engine did not reach the waiting stage for the requested issue')
}
const marker = `<!-- orca-qa:${runId}:${sha} -->`
const receiver = new GitHubQaWebhookReceiver({
  secret,
  appSecret,
  stateFile,
  ...(webhookHost ? { host: webhookHost } : {}),
  ...(Number.isInteger(webhookPort) && webhookPort > 0 ? { port: webhookPort } : {}),
  sink: qaEngineWebhookSink(engine),
  onAppCreated: async (configuration) => {
    await mkdir(dirname(appConfigFile), { recursive: true })
    await writeFile(appConfigFile, JSON.stringify(configuration), { encoding: 'utf8', mode: 0o600 })
  }
})
receiver.registerRun({ runId, owner, repo, issueNumber, marker })
const address = await receiver.start()
console.log(
  JSON.stringify({
    event: 'qa.webhook.ready',
    ...address,
    paths: ['/qa/github/webhook', '/github/app/webhook', '/github/app/create'],
    marker
  })
)

const stop = async () => {
  await receiver.stop()
  await engine.close()
  process.exit(0)
}
process.once('SIGINT', () => void stop())
process.once('SIGTERM', () => void stop())
