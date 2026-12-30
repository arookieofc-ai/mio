import type { Automation } from '../../../../shared/automations/automation-definition'
import type {
  QaAction,
  QaProject,
  QaRequest,
  QaRule,
  QaView
} from '../../../../shared/automations/qa-workflow'
import type { QaService } from '../../../automations/qa/qa-service'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import { parseGitHubRemoteIdentity } from '../../../github/repositories/github-remote-identity-parsing'

export class RuntimeAutomationQaController {
  private service: QaService | null = null

  constructor(private readonly store: RuntimeStore | null) {}

  setService(service: QaService | null): void {
    this.service = service
  }

  configure(automationId: string, workspaceId: string, rule?: QaRule): void {
    this.requireAutomation(automationId)
    this.requireService().configure(automationId, workspaceId, rule)
  }

  read(automationId: string, workspaceId: string): QaView {
    this.requireAutomation(automationId)
    return this.requireService().view(automationId, workspaceId)
  }

  async act(
    automationId: string,
    workspaceId: string,
    runId: string,
    revision: number,
    action: QaAction
  ): Promise<QaView> {
    const service = this.requireService()
    this.requireAutomation(automationId)
    const run = service.engine.store.get(runId)
    if (!run || run.automationId !== automationId || run.workspaceId !== workspaceId) {
      throw new Error('QA run not found.')
    }
    if (run.revision !== revision) {
      throw new Error('Workflow changed. Refresh and try again.')
    }
    if (action.type === 'read' || action.type === 'disable' || action.type === 'start') {
      throw new Error('Action is not available for an existing QA run.')
    }
    await service.engine.act(run, action)
    await service.engine.drain()
    return service.view(automationId, workspaceId)
  }

  async request(request: QaRequest): Promise<QaView | null> {
    const automation = this.requireAutomation(request.automationId)
    const workspaceId = automation.workspaceId
    if (!workspaceId) {
      throw new Error('QA requires an automation workspace.')
    }
    switch (request.action.type) {
      case 'read':
        return this.read(request.automationId, workspaceId)
      case 'disable':
        this.configure(request.automationId, workspaceId)
        return this.read(request.automationId, workspaceId)
      case 'start': {
        const cwd = automation.runContext?.path ?? this.store?.getRepo(automation.projectId)?.path
        if (!cwd) {
          throw new Error('QA working directory is unavailable.')
        }
        const project = request.action.submit
          ? qaProjectFromAutomation(automation, this.store)
          : null
        if (request.action.submit && !project) {
          throw new Error('QA submission requires a GitHub automation project.')
        }
        this.configure(request.automationId, workspaceId, {
          cwd,
          command: request.action.command,
          project,
          ai: request.action.ai,
          automatic: request.action.automatic
        })
        return this.read(request.automationId, workspaceId)
      }
      case 'attach':
      case 'decide':
      case 'retry':
        if (request.runId === undefined || request.revision === undefined) {
          throw new Error('QA run id and revision are required.')
        }
        return this.act(
          request.automationId,
          workspaceId,
          request.runId,
          request.revision,
          request.action
        )
    }
  }

  private requireService(): QaService {
    if (!this.service) {
      throw new Error('qa_unavailable')
    }
    return this.service
  }

  private requireAutomation(id: string): Automation {
    const automation = this.store?.listAutomations?.().find((entry) => entry.id === id)
    if (!automation) {
      throw new Error('Automation not found.')
    }
    return automation
  }
}

function qaProjectFromAutomation(
  automation: Automation,
  store: RuntimeStore | null
): QaProject | null {
  const source = automation.sourceContext
  const identity = source?.providerIdentity
  if (source?.provider !== 'github' || identity?.provider !== 'github') {
    const remote = store?.getRepo(automation.projectId)?.gitRemoteIdentity?.remoteUrl
    const parsed = remote ? parseGitHubRemoteIdentity(remote) : null
    return parsed
      ? { provider: 'github', host: parsed.host, owner: parsed.owner, repo: parsed.repo }
      : null
  }
  const owner = identity.owner.trim()
  const repo = identity.repo.trim()
  if (!owner || !repo) {
    return null
  }
  return {
    provider: 'github',
    host: identity.host?.trim() || 'github.com',
    owner,
    repo
  }
}
