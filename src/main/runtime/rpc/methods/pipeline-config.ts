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
import { defineMethod } from '../core'
import { readPipelineAgentResult } from './pipeline-agent-result'

export const PIPELINE_CONFIG_METHODS = [
  defineMethod({
    name: 'pipeline.agent.result',
    permission: 'workspace',
    params: ReadPipelineAgentResult,
    handler: readPipelineAgentResult
  }),
  defineMethod({
    name: 'pipeline.config.get',
    permission: 'workspace',
    params: GetPipelineConfig,
    handler: async (params) => {
      ensurePipelineConfigWatch()
      return loadPipelineConfig(params.workspaceRoot)
    }
  }),
  defineMethod({
    name: 'pipeline.gate.checkChanged',
    permission: 'workspace',
    params: RunPipelineCheckGate,
    handler: async (params) => runPipelineCheckGate(params)
  }),
  defineMethod({
    name: 'pipeline.review.run',
    permission: 'workspace',
    params: RunPipelineReview,
    handler: async (params) => runOpenCodeReview(params)
  }),
  defineMethod({
    name: 'pipeline.ci.watch',
    permission: 'workspace',
    params: RunPipelineCiWatch,
    handler: async (params) => runPipelineCiWatch(params)
  }),
  defineMethod({
    name: 'pipeline.pr.merge',
    permission: 'workspace',
    params: RunPipelineMerge,
    handler: async (params) => runPipelineMerge(params)
  }),
  defineMethod({
    name: 'pipeline.intent.list',
    permission: 'workspace',
    params: ListPipelineIntentLedger,
    handler: async (params) => listWorkspaceIntentLedger(params.workdir)
  }),
  defineMethod({
    name: 'pipeline.intent.add',
    permission: 'workspace',
    params: AddPipelineIntentEntry,
    handler: async (params) => {
      await recordWorkspaceIntentEntry(params.workdir, {
        source: 'manual',
        decision: params.decision,
        why: params.why,
        paths: params.paths ?? []
      })
      return listWorkspaceIntentLedger(params.workdir)
    }
  }),
  defineMethod({
    name: 'pipeline.intent.delete',
    permission: 'workspace',
    params: DeletePipelineIntentEntry,
    handler: async (params) => deleteWorkspaceIntentEntry(params.workdir, params.id)
  }),
  defineMethod({
    name: 'pipeline.intent.export',
    permission: 'workspace',
    params: ExportPipelineIntentLedger,
    handler: async (params) => exportWorkspaceIntentLedgerToRepo(params.workdir)
  }),
  defineMethod({
    name: 'pipeline.parallel.preflight',
    permission: 'workspace',
    params: RunParallelMergePreflight,
    handler: async (params) => runParallelMergePreflight(params)
  }),
  defineMethod({
    name: 'pipeline.factory.reflect',
    permission: 'workspace',
    params: RunFactoryReflect,
    handler: async (params, ctx) =>
      analyzeWorkspaceFactoryReflect(params.workdir, ctx.runtime.getOrchestrationDb())
  })
]
