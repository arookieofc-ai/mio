export type PosixStdoutFence = {
  /** POSIX script that prints the begin marker, runs the payload, then prints the end marker. */
  command: string
  /** Payload the command wrote, or null when the fence never appeared. */
  readStdout: (stdout: string) => string | null
  // Expose raw markers for binary git-show slicing; renderer bundles cannot import Buffer.
  beginMarker: string
  endMarker: string
}

// Nonce markers avoid collisions in rc output and payloads (e.g. files quoting a fixed marker). Not security-sensitive; Math.random suffices.
function nextPosixStdoutFenceNonce(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
}

/** Fence captured stdout against login rc banners, echoes and title escapes from WSL/SSH shells; label distinguishes transports. */
export function buildPosixStdoutFence(
  command: string,
  label: string,
  nonce: string = nextPosixStdoutFenceNonce()
): PosixStdoutFence {
  const beginPrefix = `__MIO_${label}_CAPTURE_BEGIN_`
  const endPrefix = `__MIO_${label}_CAPTURE_END_`
  const beginMarker = `${beginPrefix}${nonce}__`
  const endMarker = `${endPrefix}${nonce}__`
  return {
    beginMarker,
    endMarker,
    // Split markers so command echoes from ps/set -v cannot be mistaken for emitted fences.
    // Markers are [A-Za-z0-9_] only, so they need no quoting.
    command: [
      `printf %s ${beginPrefix} ${nonce}__`,
      command,
      '_mio_capture_status=$?',
      `printf %s ${endPrefix} ${nonce}__`,
      'exit $_mio_capture_status'
    ].join('\n'),
    readStdout: (stdout) => {
      // A nonce excludes payload/rc collisions; lastIndexOf handles repeated shell markers.
      const beginIndex = stdout.lastIndexOf(beginMarker)
      if (beginIndex === -1) {
        return null
      }
      const payloadStart = beginIndex + beginMarker.length
      const endIndex = stdout.indexOf(endMarker, payloadStart)
      // Early exit skips the closing fence; retain remaining output, including login-shell exit hooks.
      return endIndex === -1 ? stdout.slice(payloadStart) : stdout.slice(payloadStart, endIndex)
    }
  }
}
