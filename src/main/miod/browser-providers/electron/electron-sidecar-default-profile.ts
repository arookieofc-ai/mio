import type { RuntimeMetadata } from '../../../../shared/remote-runtime/bootstrap/runtime-bootstrap'
import { runKeyedSerializedOperation } from '../../../../shared/concurrency/keyed-serialized-operations'
import { isRecord } from '../../../../shared/validation/is-record'
import { BrowserError } from '../../../browser/browser-error'

type SidecarRequest = (
  metadata: RuntimeMetadata,
  method: string,
  params: unknown
) => Promise<unknown>

function defaultProfileId(value: unknown): string | null {
  const id = isRecord(value) ? value.defaultProfileId : undefined
  return typeof id === 'string' && id.length > 0 && id !== 'default' ? id : null
}

export class ElectronSidecarDefaultProfileCache {
  private value: string | null | undefined
  private queue = new Map<string, Promise<void>>()

  reset(): void {
    this.value = undefined
    this.queue = new Map()
  }

  // A read queued behind a mutation must observe its outcome, even if the RPC failed after writing.
  track<T>(method: string, run: () => Promise<T>): Promise<T> {
    if (
      method !== 'browserProfileList' &&
      method !== 'browserProfileSetDefault' &&
      method !== 'browserProfileDelete'
    ) {
      return run()
    }
    const queue = this.queue
    return runKeyedSerializedOperation(queue, 'default', async () => {
      if (queue !== this.queue) {
        throw new BrowserError('browser_unavailable', 'The browser sidecar restarted.')
      }
      this.value = undefined
      const result = await run()
      if (queue === this.queue && method !== 'browserProfileDelete') {
        this.value = defaultProfileId(result)
      }
      return result
    })
  }

  resolve(
    metadata: RuntimeMetadata | null,
    available: boolean,
    request: SidecarRequest
  ): Promise<string | null> {
    if (!metadata || !available) {
      return Promise.resolve(null)
    }
    const queue = this.queue
    return runKeyedSerializedOperation(queue, 'default', async () => {
      if (queue !== this.queue) {
        throw new BrowserError('browser_unavailable', 'The browser sidecar restarted.')
      }
      if (this.value !== undefined) {
        return this.value
      }
      const result = await request(metadata, 'browser.profileList', {}).catch((error: unknown) => {
        if (
          error instanceof BrowserError &&
          (error.code === 'method_not_found' || error.code === 'browser_profile_unavailable')
        ) {
          return null
        }
        throw error
      })
      if (queue !== this.queue) {
        throw new BrowserError('browser_unavailable', 'The browser sidecar restarted.')
      }
      this.value = defaultProfileId(result)
      return this.value
    })
  }
}
