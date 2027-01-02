const FIRST_RETRY_MS = 5_000
const MAX_RETRY_MS = 60_000

export class MobilePushRegistrationRetry {
  private timer: ReturnType<typeof setTimeout> | undefined
  private delay = FIRST_RETRY_MS

  schedule(run: () => void): void {
    if (this.timer !== undefined) {
      return
    }
    this.timer = setTimeout(() => {
      this.timer = undefined
      run()
    }, this.delay)
    this.delay = Math.min(this.delay * 2, MAX_RETRY_MS)
  }

  reset(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    this.delay = FIRST_RETRY_MS
  }
}
