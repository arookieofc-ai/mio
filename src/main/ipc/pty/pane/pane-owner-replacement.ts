import type { Store } from '../../../persistence/loading-store/store'
import type { PersistPtyBindingArgs } from '../../../persistence/loading-store/terminal-bindings/pty-binding-persistence'
import type { ReplacedPaneOwner } from './replaced-pane-owner'

/** Swap inside the durable mutation: accept the stopped ID or a renderer-cleared leaf; another owner wins. */
export function swapReplacedPaneBinding(
  store: Store,
  binding: PersistPtyBindingArgs,
  replaced: ReplacedPaneOwner
): () => PersistPtyBindingArgs | null {
  return () => {
    const bound =
      store.getWorkspaceSession().terminalLayoutsByTabId?.[binding.tabId]?.ptyIdsByLeafId?.[
        binding.leafId
      ]
    // Unbound is ok: the renderer's pre-connect clear can withdraw it (split tab).
    if (bound !== undefined && bound !== replaced.ptyId) {
      return null
    }
    return replaced.dropsIncarnation ? { ...binding, dropsIncarnation: true } : binding
  }
}

/** Clears a stopped id's binding and keeps the pane; false when another owner took the pane.
 *  A store that saves no bindings has none to clear. */
export async function retireReplacedPaneBinding(
  store: Partial<Pick<Store, 'retirePtyBinding'>> | null | undefined,
  replaced: ReplacedPaneOwner & {
    pane: NonNullable<ReplacedPaneOwner['pane']>
    /** Also fence on the saved incarnation, for an id the host reported absent rather than stopped. */
    absenceFence?: { incarnationId: string | undefined }
  }
): Promise<boolean> {
  const { hostId, ...pane } = replaced.pane
  return (
    (await store?.retirePtyBinding?.(
      { ...pane, ptyId: replaced.ptyId },
      hostId,
      replaced.absenceFence
    )) ?? true
  )
}

/** Best effort: a failed replacement must not leave the stopped id bound for the remount to reattach. */
export async function releaseStoppedPaneBinding(
  store: Store | undefined,
  replaced: ReplacedPaneOwner
): Promise<void> {
  if (!store || !replaced.pane) {
    return
  }
  try {
    await retireReplacedPaneBinding(store, { ...replaced, pane: replaced.pane })
  } catch (error) {
    console.warn('[pty] could not clear the stopped pane binding after a failed restart:', error)
  }
}
