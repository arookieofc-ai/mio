import type * as GithubTaskIdentityModule from '../../../tasks/item-detail/github-task-identity'
import type * as TaskItemStateModule from '../../../tasks/item-detail/use-mobile-tasks-item-state'
import type * as TaskDraftRowsModule from '../../../tasks/item-detail/task-draft-rows'
import type * as DurableDraftFieldsModule from '../../../drafts/durable-draft-fields'
import { useLayoutEffect, useRef } from 'react'
import type { operationModuleLoader } from '../module-mounting/operation-module-loader'
import type { ActionableTaskItem } from '../../../tasks/mobile-tasks-project-workspace-types'
import type { DetailPayload } from '../../../tasks/mobile-tasks-provider-detail-types'
import type { RpcClient } from '../../../transport/rpc/rpc-client-contract'
import type { MountContext } from '../scenarios/recording-scenario'
import { projectObservable } from './observable-model'
import { captureValue, type RecordedValue } from '../goldens/recording-values'

// Recording projections use the same native mutation, selection and file owners as the screen.
function useTaskStateAndSelection(
  modules: ReturnType<typeof operationModuleLoader>,
  model: Record<string, unknown>,
  fixture: Record<string, unknown>
) {
  const { useMobileTasksItemState } = modules.load<typeof TaskItemStateModule>(
    'mobile/src/tasks/item-detail/use-mobile-tasks-item-state.tsx'
  )
  const { useMobileTasksSelection, githubTaskKey } = modules.load<typeof GithubTaskIdentityModule>(
    'mobile/src/tasks/item-detail/github-task-identity.ts'
  )
  const { useTaskCommentDraft } = modules.load<typeof TaskDraftRowsModule>(
    'mobile/src/tasks/item-detail/task-draft-rows.ts'
  )
  const itemState = useMobileTasksItemState()
  const selection = useMobileTasksSelection(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the mount adapter stores its actual recording client in this field.
    model.client as RpcClient,
    itemState.readDetailPayload,
    itemState.reconcilePrFileConnection
  )
  // The comment box is kept per item, so its fixture text goes in once the item is selected.
  const [itemCommentDraft, setItemCommentDraft] = useTaskCommentDraft(selection.actionItem)
  const state = { ...itemState, itemCommentDraft, setItemCommentDraft }
  const { resetDurableDraftFieldsForTests } = modules.load<typeof DurableDraftFieldsModule>(
    'mobile/src/drafts/durable-draft-fields.ts'
  )
  // The recording's document ends at unmount, and its unsaved draft timers end with it as a page's would.
  useLayoutEffect(() => resetDurableDraftFieldsForTests, [])
  const commentSeeded = useRef(false)
  useLayoutEffect(() => {
    if (
      !commentSeeded.current &&
      selection.actionItem &&
      typeof fixture.itemCommentDraft === 'string'
    ) {
      commentSeeded.current = true
      setItemCommentDraft(fixture.itemCommentDraft)
    }
  })
  useLayoutEffect(() => {
    const isStateKey = (key: string): key is keyof typeof state => key in state
    for (const [field, value] of Object.entries(fixture)) {
      const setterName = `set${field[0].toUpperCase()}${field.slice(1)}`
      const setter: unknown = isStateKey(setterName) ? state[setterName] : undefined
      if (typeof setter === 'function') {
        setter(value)
      }
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: action adapters declare the concrete provider fixture they dispatch below.
    const selected = (fixture.actionItem ?? null) as ActionableTaskItem | null
    selection.setActionItem(selected)
    if (
      selected?.provider === 'github' &&
      fixture.detailPayload &&
      typeof fixture.detailPayload === 'object'
    ) {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the adapter's declared GitHub detail fixture supplies the consumed members; provenance comes from its selected item.
      state.setDetailPayload({
        ...fixture.detailPayload,
        targetKey: githubTaskKey(selected.source)
      } as DetailPayload)
    }
  }, [])
  return { state, selection }
}

export type TaskActionObservedField = keyof ReturnType<typeof useTaskStateAndSelection>['state']

// Observe the committed projection, leaving the real owner and every setter untouched.
export function useCommittedOwnerProjection(
  context: MountContext,
  owners: Record<string, unknown>
) {
  const previous = useRef<Record<string, RecordedValue> | null>(null)
  useLayoutEffect(() => {
    const next: Record<string, RecordedValue> = {}
    for (const field of Object.keys(owners).sort()) {
      const value = owners[field]
      // Refs hold a mutable current, not committed state.
      if (
        typeof value === 'function' ||
        field === 'copiedLinkResetTimerRef' ||
        field === 'detailRefreshRequested'
      ) {
        continue
      }
      const read = () => {
        const projected = projectObservable(value)
        return { projected, captured: captureValue(projected) }
      }
      const { projected, captured } = context.captureObservation
        ? context.captureObservation('committed owner projection', read)
        : read()
      next[field] = captured
      if (
        !previous.current ||
        JSON.stringify(previous.current[field]) !== JSON.stringify(next[field])
      ) {
        context.effect(field, projected)
      }
    }
    previous.current = next
  })
}
