import * as z from 'zod'
import { deferredRpc } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'
import {
  automationListSchema,
  automationSchema,
  runSchema,
  runsPageSchema,
  projectInventorySchema,
  setupInventorySchema,
  sshInventorySchema
} from './automation-reply-schema'

export const automationListRead = deferredRpc.requireResultOrThrow({
  name: 'automation.mobile-list',
  method: 'automation.list',
  read: rpcResultVariant('owned-automations', automationListSchema)
})
export const automationShowRead = deferredRpc.requireResultOrThrow({
  name: 'automation.mobile-show',
  method: 'automation.show',
  read: rpcResultVariant('automation', z.object({ automation: automationSchema }))
})
export const automationCreateWrite = deferredRpc.requireResultOrThrow({
  name: 'automation.mobile-create',
  method: 'automation.create',
  read: rpcResultVariant('automation', z.object({ automation: automationSchema }))
})
export const automationUpdateWrite = deferredRpc.requireResultOrThrow({
  name: 'automation.mobile-update',
  method: 'automation.update',
  read: rpcResultVariant('automation', z.object({ automation: automationSchema }))
})
export const automationDeleteWrite = deferredRpc.requireResultOrThrow({
  name: 'automation.mobile-delete',
  method: 'automation.delete',
  read: rpcResultVariant('removed', z.object({ removed: z.boolean(), id: z.string() }))
})
export const automationRunWrite = deferredRpc.requireResultOrThrow({
  name: 'automation.mobile-run-now',
  method: 'automation.runNow',
  read: rpcResultVariant('run', z.object({ run: runSchema }))
})
export const automationRunsRead = deferredRpc.requireResultOrThrow({
  name: 'automation.mobile-runs',
  method: 'automation.runs',
  read: rpcResultVariant('runs-page', runsPageSchema)
})
// An old host ignores `runId` and lists instead, which reads as no `run`.
export const automationRunRead = deferredRpc.requireResultOrThrow({
  name: 'automation.mobile-run',
  method: 'automation.runs',
  read: rpcResultVariant('run', z.object({ run: runSchema.optional() }))
})
export const automationProjectsRead = deferredRpc.requireResultOrThrow({
  name: 'project.mobile-automation-inventory',
  method: 'project.list',
  read: rpcResultVariant('projects', projectInventorySchema)
})
export const automationSetupsRead = deferredRpc.requireResultOrThrow({
  name: 'projectHostSetup.mobile-automation-inventory',
  method: 'projectHostSetup.list',
  read: rpcResultVariant('setups', setupInventorySchema)
})
export const automationSshTargetsRead = deferredRpc.requireResultOrThrow({
  name: 'ssh.mobile-automation-destinations',
  method: 'ssh.listTargetSummaries',
  read: rpcResultVariant('ssh-targets', sshInventorySchema)
})

export const automationWorkspacesRead = deferredRpc.requireResultOrThrow({
  name: 'worktree.mobile-automation-inventory',
  method: 'worktree.list',
  read: rpcResultVariant(
    'managed-workspaces',
    z.object({
      worktrees: z.array(z.unknown()),
      totalCount: z.number(),
      truncated: z.boolean(),
      hostScope: z.object({ hostIds: z.array(z.string()), omittedHostIds: z.array(z.string()) })
    })
  )
})
