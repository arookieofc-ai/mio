import { deferredRpc } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'
import {
  hostPlatformSchema,
  hostRepoCatalogSnapshotSchema,
  hostScreenUnreadReplySchema,
  hostSshTargetSummariesSchema,
  hostViewSettingsSchema,
  worktreeArchiveHookTrustSchema
} from './host-screen-reply-schema'

// Decorative reads skip refusals and retry on refresh; malformed accepted replies throw into the refresh/settings catches. Writes read no body.

// The host screen's repo poll: repeats of an unchanged catalog cost a snapshot id, not every icon.
export const hostRepoCatalogSnapshotRead = deferredRpc.successOrSkip({
  name: 'repo.host-catalog-snapshot-or-skip',
  method: 'repo.list',
  read: rpcResultVariant('repo-catalog-snapshot', hostRepoCatalogSnapshotSchema)
})

// Older hosts may lack the cross-host catalog method.
export const hostSshTargetSummariesRead = deferredRpc.successOrSkip({
  name: 'ssh.host-target-summaries-or-skip',
  method: 'ssh.listTargetSummaries',
  read: rpcResultVariant('ssh-target-summaries', hostSshTargetSummariesSchema)
})

export const hostPlatformRead = deferredRpc.successOrSkip({
  name: 'host.platform-or-skip',
  method: 'host.platform',
  read: rpcResultVariant('host-platform', hostPlatformSchema)
})

// Keep null ui.get results throwing into the host screen’s catch; New Workspace deliberately uses a different, degrading reader.
export const hostViewSettingsRead = deferredRpc.successOrSkip({
  name: 'ui.host-view-settings-or-skip',
  method: 'ui.get',
  read: rpcResultVariant('ui-view-settings', hostViewSettingsSchema)
})

// Best-effort: local state already moved and no reply body is read.
export const hostViewSettingsWrite = deferredRpc.successOrSkip({
  name: 'ui.set-host-view-settings-or-skip',
  method: 'ui.set',
  read: rpcResultVariant('ui-view-settings-written', hostScreenUnreadReplySchema)
})

export const hostCardLayoutWrite = deferredRpc.successOrSkip({
  name: 'settings.update-card-layout-or-skip',
  method: 'settings.update',
  read: rpcResultVariant('card-layout-written', hostScreenUnreadReplySchema)
})

// Optimistic row writes skip refusals; source-control’s review-link write uses the same method but throws so the composer can report failure.
export const worktreePinWrite = deferredRpc.successOrSkip({
  name: 'worktree.set-pinned-or-skip',
  method: 'worktree.set',
  read: rpcResultVariant('pin-written', hostScreenUnreadReplySchema)
})

// Rename reports refusal so the sheet can keep the text and offer Retry.
export const worktreeDisplayNameWrite = deferredRpc.requireResultOrThrowMessage({
  name: 'worktree.set-display-name',
  method: 'worktree.set',
  read: rpcResultVariant('display-name-written', hostScreenUnreadReplySchema)
})

export const worktreeSleep = deferredRpc.successOrSkip({
  name: 'worktree.sleep-or-skip',
  method: 'worktree.sleep',
  read: rpcResultVariant('worktree-slept', hostScreenUnreadReplySchema)
})

// A refused read leaves the archive hook unverified, so deletion does not run it.
export const worktreeArchiveHookTrustRead = deferredRpc.successOrSkip({
  name: 'repo.archive-hook-trust-or-skip',
  method: 'repo.hooks',
  read: rpcResultVariant('archive-hook-trust', worktreeArchiveHookTrustSchema)
})

// Deletion reads acceptance only; refusal restores the row and an archive-hook refusal offers Delete Anyway.
export const worktreeRemove = deferredRpc.successOrSkip({
  name: 'worktree.remove-or-skip',
  method: 'worktree.rm',
  read: rpcResultVariant('worktree-removed', hostScreenUnreadReplySchema)
})

// A folder row's delete; desktops from before phones could remove folder workspaces refuse it.
export const folderWorkspaceRemove = deferredRpc.successOrSkip({
  name: 'folder-workspace.remove-or-skip',
  method: 'folderWorkspace.delete',
  read: rpcResultVariant('folder-workspace-removed', hostScreenUnreadReplySchema)
})

// Navigation never waits for activation. The host list ignores its reply; session startup inspects accepted headless replies for advice and treats refusal as no advice.
export const worktreeActivate = deferredRpc.successOrSkip({
  name: 'worktree.activate-or-skip',
  method: 'worktree.activate',
  read: rpcResultVariant('worktree-activated', hostScreenUnreadReplySchema)
})
