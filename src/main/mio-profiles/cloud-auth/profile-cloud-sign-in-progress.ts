import type { MioCloudSignInProgress } from '../../../shared/mio-profiles/mio-profiles'

type ProgressListener = (progress: MioCloudSignInProgress | null) => void

// Only the newest attempt owns progress; late updates from older attempts are ignored.
let current: { attempt: number; link: string | null; cancel: () => void } | null = null
const listeners = new Set<ProgressListener>()

export function getMioCloudSignInProgress(): MioCloudSignInProgress | null {
  return current ? { link: current.link } : null
}

export function onMioCloudSignInProgress(listener: ProgressListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function cancelMioCloudSignIn(): void {
  current?.cancel()
}

function update(next: typeof current): void {
  current = next
  const progress = getMioCloudSignInProgress()
  for (const listener of listeners) {
    try {
      listener(progress)
    } catch (error) {
      console.warn('[mio-profiles] Sign-in progress listener failed:', error)
    }
  }
}

export function startMioCloudSignInProgress(attempt: number, cancel: () => void): void {
  update({ attempt, link: null, cancel })
}

export function setMioCloudSignInLink(attempt: number, link: string | null): void {
  if (current?.attempt === attempt && current.link !== link) {
    update({ ...current, link })
  }
}

export function endMioCloudSignInProgress(attempt?: number): void {
  if (current && (attempt === undefined || current.attempt === attempt)) {
    update(null)
  }
}
