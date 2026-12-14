import { projectNativeChatTaskListFrame } from '../../../../../../shared/native-chat/input/task-lists/native-chat-task-list-frames'
import { createNativeChatGoalProjection } from '../../../../../../shared/native-chat/transcript/turns/native-chat-goal-projection'

export function createNativeChatConversationProjection() {
  return createNativeChatGoalProjection(projectNativeChatTaskListFrame)
}
