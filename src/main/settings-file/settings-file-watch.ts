import { readlink, realpath, stat } from 'node:fs/promises'
import { watch, type FSWatcher } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'

const RETRY_MS = 60_000
const MAX_LINKS = 40

/** After `ready`, a read misses no later change. */
export type SettingsFileWatch = { close: () => void; ready: Promise<void> }

/** The file, every link it goes through, and where it ends, which may not exist. */
async function linkChain(path: string): Promise<{ entries: Set<string>; complete: boolean }> {
  const entries = new Set([path])
  let entry = path
  for (let count = 0; count < MAX_LINKS; count++) {
    const next = await readlink(entry).catch(() => null)
    if (next === null) {
      break
    }
    // A relative link starts from its folder's real location.
    const folder = await realpath(dirname(entry)).catch(() => dirname(entry))
    entry = resolve(folder, next)
    entries.add(entry)
  }
  const target = await realpath(path).catch(() => null)
  if (target !== null) {
    entries.add(target)
  }
  return { entries, complete: target !== null }
}

/** Watches the folder of each file in the chain, so replacing any of them is noticed. */
export function watchSettingsFile(path: string, onChange: () => void): SettingsFileWatch {
  let closed = false
  const watchers = new Map<string, FSWatcher>()
  const retries = new Set<ReturnType<typeof setTimeout>>()

  const retryLater = (): void => {
    const timer = setTimeout(() => {
      retries.delete(timer)
      changed()
    }, RETRY_MS)
    timer.unref?.()
    retries.add(timer)
  }

  const followLinks = async (): Promise<void> => {
    const { entries, complete } = await linkChain(path)
    if (closed) {
      return
    }
    for (const [entry, watcher] of watchers) {
      // A file that is briefly missing usually comes back in the same place.
      if (complete && !entries.has(entry)) {
        watchers.delete(entry)
        watcher.close()
      }
    }
    for (const entry of entries) {
      if (watchers.has(entry)) {
        continue
      }
      try {
        // Watch the folder so replacing the file itself is noticed; filter to this name.
        const watcher = watch(dirname(entry), { persistent: false }, (_event, name) => {
          if (!name || name.toString() === basename(entry)) {
            changed()
          }
        })
        watcher.on('error', () => {
          watchers.delete(entry)
          watcher.close()
          retryLater()
        })
        watchers.set(entry, watcher)
      } catch {
        retryLater()
      }
    }
    // Resolve once the entries that exist have settled, so a later read misses no change.
    await Promise.all(
      [...entries].map((entry) =>
        stat(entry).then(
          () => undefined,
          () => undefined
        )
      )
    )
  }

  // One at a time, so an older look at the links never replaces a newer one.
  let following = followLinks()
  function changed(): void {
    following = following.then(followLinks)
    void following.then(() => !closed && onChange())
  }

  return {
    ready: following,
    close: () => {
      closed = true
      retries.forEach(clearTimeout)
      watchers.forEach((watcher) => watcher.close())
    }
  }
}
