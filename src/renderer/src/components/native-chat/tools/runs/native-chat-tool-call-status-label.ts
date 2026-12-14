import type { Translate } from '@/i18n/use-translate'
import type { NativeChatToolCallsInspectorStatus } from './native-chat-tool-calls-inspector-model'

export function nativeChatToolCallsInspectorStatusLabel(
  status: NativeChatToolCallsInspectorStatus,
  t: Translate
): string {
  switch (status) {
    case 'running':
      return t('components.native-chat.tool.inspector.status.running', 'Running')
    case 'completed':
      return t('components.native-chat.tool.inspector.status.completed', 'Completed')
    case 'failed':
      return t('components.native-chat.tool.inspector.status.failed', 'Failed')
    case 'interrupted':
      return t('components.native-chat.tool.inspector.status.interrupted', 'Interrupted')
    case 'unknown':
      return t('components.native-chat.tool.inspector.status.unknown', 'Settled')
  }
}
