// Mirrored MCP environment tokens require owner-only writes.
export const RUNTIME_CONFIG_WRITE = { mode: 0o600 } as const
