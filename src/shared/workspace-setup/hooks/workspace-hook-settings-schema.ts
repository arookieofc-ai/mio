import { z } from 'zod'
import { lazyZodObject } from '../../schema/lazy-zod-schema'

export const WorkspaceHookSettingsSchema = lazyZodObject(() => ({
  mode: z.enum(['auto', 'override']),
  setupRunPolicy: z.enum(['ask', 'run-by-default', 'skip-by-default']).optional(),
  setupAgentStartupPolicy: z.enum(['start-immediately', 'wait-for-setup']).optional(),
  commandSourcePolicy: z.enum(['shared-only', 'local-only', 'run-both']).optional(),
  scripts: z.object({
    setup: z.string(),
    devcontainerCommands: z.array(z.string()).optional(),
    archive: z.string()
  })
}))
