import type { HandlerGroup } from '../dispatch/handler-group-manifest'

// Split from handler-group-manifest.ts to keep it under the max-lines limit.
export const MCP_HANDLER_GROUPS: readonly HandlerGroup[] = [
  {
    name: 'mcp-editor',
    keys: ['mcp editor'],
    load: async () => (await import('./mcp-editor.js')).MCP_EDITOR_HANDLERS
  },
  {
    name: 'mcp-task-debug',
    keys: ['mcp task-debug'],
    load: async () => (await import('./mcp-task-debug.js')).MCP_TASK_DEBUG_HANDLERS
  },
  {
    name: 'mcp',
    keys: ['mcp connect'],
    load: async () => (await import('./mcp-connect.js')).MCP_HANDLERS
  },
  {
    name: 'mcp-exec',
    keys: ['mcp exec', 'mcp env'],
    load: async () => (await import('./mcp-exec.js')).MCP_EXEC_HANDLERS
  }
]
