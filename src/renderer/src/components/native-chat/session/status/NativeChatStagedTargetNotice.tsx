import { useTranslate } from '@/i18n/use-translate'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import type { StructuredAgentSessionStagedTargetSelection } from '../../../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'

export function NativeChatStagedTargetNotice({
  target
}: {
  target: StructuredAgentSessionStagedTargetSelection | undefined
}): React.JSX.Element | null {
  const t = useTranslate()
  if (!target) {
    return null
  }
  const model = target.modelLabel ?? target.options?.model
  return (
    <div className="px-3 pb-1 text-xs text-muted-foreground" data-native-chat-staged-target="true">
      {t('components.native-chat.pending.harnessSwitch', 'Next turn uses {{agent}}{{model}}', {
        agent: structuredAgentLabel(target.agent),
        model: model ? ` · ${model}` : ''
      })}
    </div>
  )
}
