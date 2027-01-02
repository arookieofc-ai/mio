import {
  AddPipelineIntentEntry,
  DeletePipelineIntentEntry,
  ExportPipelineIntentLedger,
  GetPipelineConfig,
  ListPipelineIntentLedger,
  ReadPipelineAgentResult,
  RunFactoryReflect,
  RunParallelMergePreflight,
  RunPipelineCheckGate,
  RunPipelineCiWatch,
  RunPipelineMerge,
  RunPipelineReview
} from '../../../../shared/rpc-contract/github/github-pipeline-params'
import { analyzeWorkspaceFactoryReflect } from '../../../automations/factory-reflect-service'
import { loadPipelineConfig } from '../../../github/pipeline/pipeline-config-loader'
import { ensurePipelineConfigWatch } from '../../../github/pipeline/pipeline-config-watcher'
import {
  runPipelineCheckGate,
  runPipelineCiWatch,
  runPipelineMerge
} from '../../../github/pipeline/pipeline-stage-runners'
import { runOpenCodeReview } from '../../../github/review/open-code-review-runner'
import {
  deleteWorkspaceIntentEntry,
  exportWorkspaceIntentLedgerToRepo,
  listWorkspaceIntentLedger,
  recordWorkspaceIntentEntry
} from '../../../intent-ledger/intent-ledger-store'
import { runParallelMergePreflight } from '../../../orchestration/merge-tree-preflight-runner'
import { workspaceMethod } from './method-by-permission'
import { readPipelineAgentResult } from './pipeline-agent-result'

export const PIPELINE_CONFIG_METHODS = [
  workspaceMethod('pipeline.agent.result', ReadPipelineAgentResult, readPipelineAgentResult),
  workspaceMethod('pipeline.config.get', GetPipelineConfig, async (params) => {
    ensurePipelineConfigWatch()
    return loadPipelineConfig(params.workspaceRoot)
  }),
  workspaceMethod('pipeline.gate.checkChanged', RunPipelineCheckGate, async (params) =>
    runPipelineCheckGate(params)
  ),
  workspaceMethod('pipeline.review.run', RunPipelineReview, async (params) =>
    runOpenCodeReview(params)
  ),
  workspaceMethod('pipeline.ci.watch', RunPipelineCiWatch, async (params) =>
    runPipelineCiWatch(params)
  ),
  workspaceMethod('pipeline.pr.merge', RunPipelineMerge, async (params) =>
    runPipelineMerge(params)
  ),
  workspaceMethod('pipeline.intent.list', ListPipelineIntentLedger, async (params) =>
    listWorkspaceIntentLedger(params.workdir)
  ),
  workspaceMethod('pipeline.intent.add', AddPipelineIntentEntry, async (params) => {
    await recordWorkspaceIntentEntry(params.workdir, {
      source: 'manual',
      decision: params.decision,
      why: params.why,
      paths: params.paths ?? []
    })
    return listWorkspaceIntentLedger(params.workdir)
  }),
  workspaceMethod('pipeline.intent.delete', DeletePipelineIntentEntry, async (params) =>
    deleteWorkspaceIntentEntry(params.workdir, params.id)
  ),
  workspaceMethod('pipeline.intent.export', ExportPipelineIntentLedger, async (params) =>
    exportWorkspaceIntentLedgerToRepo(params.workdir)
  ),
  workspaceMethod('pipeline.parallel.preflight', RunParallelMergePreflight, async (params) =>
    runParallelMergePreflight(params)
  ),
  workspaceMethod('pipeline.factory.reflect', RunFactoryReflect, async (params, ctx) =>
    analyzeWorkspaceFactoryReflect(params.workdir, ctx.runtime.getOrchestrationDb())
  )
]
