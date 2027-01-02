import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { connectionHostStatusRead } from '../../query/host-status-query'
import {
  taskLinearStatusSchema,
  taskPreferenceWriteSchema,
  taskPreflightSchema,
  taskRuntimeStatusSchema,
  taskUiStateSchema
} from './task-runtime-reply-schema'

// Task hydration requires status; create-time capability probing may skip the same method’s refusal.
export const taskRuntimeStatusRead = connectionHostStatusRead(
  deferredRpc.requireResultOrThrowMessage({
    name: 'status.task-runtime',
    method: 'status.get',
    read: rpcResultVariant('runtime-status', taskRuntimeStatusSchema)
  })
)

// Persisted UI state is advisory; refusal retains screen defaults.
export const taskUiStateRead = deferredRpc.successOrSkip({
  name: 'ui.task-state-or-skip',
  method: 'ui.get',
  read: rpcResultVariant('ui-state-member', taskUiStateSchema)
})

export const taskPreflightRead = deferredRpc.successOrSkip({
  name: 'preflight.task-tooling-or-skip',
  method: 'preflight.check',
  read: rpcResultVariant('task-preflight', taskPreflightSchema)
})

export const taskLinearStatusRead = deferredRpc.successOrSkip({
  name: 'linear.task-status-or-skip',
  method: 'linear.status',
  read: rpcResultVariant('linear-status', taskLinearStatusSchema)
})

// Awaited writes surface refusal; fire-and-forget calls consume neither acceptance nor payload.
export const taskUiStateWrite = deferredRpc.requireResultOrThrowMessage({
  name: 'ui.set-task-state',
  method: 'ui.set',
  read: rpcResultVariant('ui-state-written', taskPreferenceWriteSchema)
})

// Settings writes are best-effort because the picker already reflects the local change.
export const taskSettingsWrite = deferredRpc.successOrSkip({
  name: 'settings.update-task-preference-or-skip',
  method: 'settings.update',
  read: rpcResultVariant('setting-written', taskPreferenceWriteSchema)
})

// Preserve legacy acceptance: switch refusal still reloads Linear context; only transport rejection reaches error copy.
export const linearWorkspaceSelect = deferredRpc.successOrSkip({
  name: 'linear.select-workspace-or-skip',
  method: 'linear.selectWorkspace',
  read: rpcResultVariant('linear-workspace-selection', taskPreferenceWriteSchema)
})
