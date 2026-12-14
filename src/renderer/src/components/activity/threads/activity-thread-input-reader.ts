import { shallowExceptWorkspaceActivity } from '@/store/workspaces/catalog/workspace-activity-revision'
import {
  getActivityThreadInputs,
  type ActivityThreadInputs,
  type ActivityThreadMode
} from './activity-thread-projection'

function sameProjectSessionInputs(previous: ActivityThreadInputs, current: ActivityThreadInputs) {
  return (
    previous.agentStatusEpoch === current.agentStatusEpoch &&
    previous.chatNames === current.chatNames &&
    previous.scope === current.scope &&
    shallowExceptWorkspaceActivity(previous.storeData, current.storeData)
  )
}

export function createThreadInputReader(mode: ActivityThreadMode, projectSessions: boolean) {
  if (!projectSessions) {
    return () => getActivityThreadInputs(mode)
  }
  let previous: ActivityThreadInputs | undefined
  let revision: ActivityThreadInputs
  return () => {
    const inputs = getActivityThreadInputs(mode)
    if (inputs !== previous) {
      if (!previous || !sameProjectSessionInputs(previous, inputs)) {
        revision = inputs
      }
      previous = inputs
    }
    return revision
  }
}
