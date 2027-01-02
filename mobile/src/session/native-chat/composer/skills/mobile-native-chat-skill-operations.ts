import { deferredRpc } from '../../../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../../../transport/rpc/rpc-operation-result-reader'
import { skillDiscoveryReplySchema } from './mobile-native-chat-skill-reply-schema'

// Mobile names the workspace and lets the host resolve and scan it; see SKILL_DISCOVER_WORKSPACE_CAPABILITY.
export const nativeChatSkillDiscoveryRead = deferredRpc.successOrSkip({
  name: 'skills.discover-or-skip',
  method: 'skills.discover',
  read: rpcResultVariant('skill-discovery', skillDiscoveryReplySchema)
})
