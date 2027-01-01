import type { ComposerTargetState } from './composer-target-state-contract'
import type { ComposerExternalSyncState } from './composer-external-sync-contract'
import { useHostRuntimeEffects } from './workspace-target/host-runtime-effects'
import { useLinkedItemLookupEffects } from './linked-work-items/linked-item-lookup-effects'
import { useGitHubSourceApplication } from './linked-work-items/github-source-application'
import { useGitHubSubmitResolution } from './linked-work-items/github-submit-resolution'

export function useComposerExternalSync(target: ComposerTargetState): ComposerExternalSyncState {
  const hostRuntimeEffects = useHostRuntimeEffects(target)
  const linkedItemLookupEffects = useLinkedItemLookupEffects(target)
  const githubSourceApplication = useGitHubSourceApplication(target)
  const githubSubmitResolution = useGitHubSubmitResolution(target)
  return {
    hostRuntimeEffects,
    linkedItemLookupEffects,
    githubSourceApplication,
    githubSubmitResolution
  }
}
