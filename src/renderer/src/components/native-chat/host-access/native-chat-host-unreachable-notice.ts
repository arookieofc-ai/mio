import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { toRuntimeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'

/** "Can't reach <host>", for work its host could not take. */
export function nativeChatHostUnreachableNotice(environmentId: string): string {
  return translate(
    'auto.store.slices.runtime.status.runtimeHostUnreachableNamed',
    "Can't reach {{hostName}}",
    {
      hostName: selectExecutionHostDisplayLabel(
        useAppStore.getState(),
        toRuntimeExecutionHostId(environmentId)
      )
    }
  )
}
