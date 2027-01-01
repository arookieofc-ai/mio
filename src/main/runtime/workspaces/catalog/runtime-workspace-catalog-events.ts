import { onMcpHostListSignInChanged } from '../../../mcp-servers/mcp-host-list-sign-in'
import { noteMcpHostListChanged } from '../../../mcp-servers/mcp-host-list-changes'
import { MioRuntimeWithGetStatus } from '../../hosts/runtime-status'

export abstract class RuntimeWorkspaceCatalogEvents extends MioRuntimeWithGetStatus {
  abstract invalidateResolvedWorktreeCache(): void

  // Renderer meta writes skip its notifier after optimistic updates; remote clients still need invalidation.
  notifyWorktreesChangedForRemoteClients(repoId: string): void {
    this.invalidateResolvedWorktreeCache()
    this.emitClientEvent({ type: 'worktreesChanged', repoId })
  }

  /** A background removal started or ended; every client refetches and reads the `removing` marker. */
  publishWorktreeRemovalChange(repoId: string): void {
    this.invalidateResolvedWorktreeCache()
    this.notifyWorktreesChanged(repoId)
  }

  // A sign-in finishing, failing to start or getting lost changes a row outside mcpServers.* calls.
  protected readonly stopMcpServerSignInWatch = onMcpHostListSignInChanged((meta) =>
    this.notifyMcpServersChanged(meta)
  )

  /** This host's MCP server list changed; its windows and every other client re-read it. */
  notifyMcpServersChanged(meta?: { displayOnly?: boolean }): void {
    if (!meta?.displayOnly) {
      noteMcpHostListChanged()
    }
    this.notifier?.mcpServersChanged?.()
    this.emitClientEvent({ type: 'mcpServersChanged' })
  }
}
