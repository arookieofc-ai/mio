import type { ComposerDecisions } from './composer-decisions'
import type { ComposerTargetState } from './composer-target-state-contract'

import {
  type ComposerStateInput,
  useComposerTargetStore
} from './workspace-target/composer-target-store'
import { useComposerInitialTargetState } from './workspace-target/initial-target-state'
import { useComposerRuntimeTargetSelection } from './workspace-target/runtime-target-selection'
import { useComposerSourceContextState } from './linked-work-items/source-context-state'
import { useWorkspaceIdentityState } from './workspace-identity/workspace-identity-state'
import { useComposerAsyncState } from './async-composer-state'
import { useComposerProviderRuntimeSync } from './workspace-setup/provider-runtime-sync'
import { useDerivedComposerState } from './derived-composer-state'
import { useDraftTargetSync } from './workspace-target/draft-target-sync'
import { needsVisibleRunTargetHost } from '@/lib/workspace/creation/run-target-host-visibility'
import { resolveComposerAgentRows } from './card-projection/composer-agent-rows-target'

export function useComposerTargetState(
  options: ComposerStateInput,
  decisions: ComposerDecisions
): ComposerTargetState {
  const composerTargetStore = useComposerTargetStore(options, decisions)
  const initialTargetSeedState = useComposerInitialTargetState(composerTargetStore)
  const seed = { ...composerTargetStore, ...initialTargetSeedState }
  const runtimeTargetSelection = useComposerRuntimeTargetSelection(seed)
  const initialTargetState = {
    ...initialTargetSeedState,
    repoId: runtimeTargetSelection.resolvedRepoId
  }
  const sourceContextState = useComposerSourceContextState({
    ...seed,
    ...runtimeTargetSelection,
    repoId: initialTargetState.repoId
  })
  const context = {
    composerTargetStore,
    initialTargetState,
    runtimeTargetSelection,
    sourceContextState
  }
  const agentRows = resolveComposerAgentRows({
    ...runtimeTargetSelection,
    selectedProjectGroup: initialTargetState.selectedProjectGroup
  })
  const workspaceIdentityState = useWorkspaceIdentityState(context, agentRows?.target.workspace)
  const asyncComposerState = useComposerAsyncState(context, workspaceIdentityState)
  const workspace = { ...context, workspaceIdentityState, asyncComposerState }
  const providerRuntimeSync = useComposerProviderRuntimeSync(workspace)
  const derivedComposerState = useDerivedComposerState(workspace)
  useDraftTargetSync(workspace)
  return {
    composerTargetStore,
    initialTargetState,
    runtimeTargetSelection: {
      ...runtimeTargetSelection,
      // Keep the active project selected; Create waits for a visible host (#38669).
      selectedTargetNeedsVisibleHost:
        !runtimeTargetSelection.isProjectGroupTarget &&
        needsVisibleRunTargetHost(
          runtimeTargetSelection.selectedWorkspaceTarget,
          composerTargetStore.hostOptions,
          runtimeTargetSelection.selectedEphemeralVmRecipeId
        )
    },
    sourceContextState,
    workspaceIdentityState,
    asyncComposerState,
    providerRuntimeSync,
    derivedComposerState
  }
}
