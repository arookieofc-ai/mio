import type { Store } from './loading-store/store'

/** Save current state without closing the writer while removal still owns it. */
export function beginProfileShutdownCheckpoint(
  store: Pick<Store, 'flushPendingOrThrowAsync'> | null | undefined,
  paneGridFlush?: Promise<void> | null
): Promise<void> {
  const checkpoint = Promise.resolve(paneGridFlush).then(async () => {
    await store?.flushPendingOrThrowAsync({ drainToStableGeneration: false, fullCheckpoint: true })
  })
  void checkpoint.catch((error) =>
    console.error('[persistence] Failed to checkpoint before shutdown:', error)
  )
  return checkpoint
}

export async function flushMiodProfileStoreForShutdown(
  store: { flushFinalOrThrowAsync(): Promise<void>; freezeWritesAsync(): Promise<void> },
  paneGrids?: { flushPaneGrids(): Promise<void> | null } | null
): Promise<void> {
  // A pane's grid still inside its write burst joins the final save.
  const flushing = paneGrids?.flushPaneGrids()
  if (flushing) {
    await flushing
  }
  try {
    await store.flushFinalOrThrowAsync()
  } finally {
    await store.freezeWritesAsync()
  }
}
