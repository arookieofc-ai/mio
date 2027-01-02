import { commandKeys } from '../discovery/command-spec'
import { JIRA_COMMAND_SPECS } from '../specs/jira'
import type { HandlerGroup } from '../dispatch/handler-group-manifest'

export const JIRA_HANDLER_GROUP: HandlerGroup = {
  name: 'jira',
  keys: commandKeys(JIRA_COMMAND_SPECS),
  load: async () => (await import('./jira.js')).JIRA_HANDLERS
}
