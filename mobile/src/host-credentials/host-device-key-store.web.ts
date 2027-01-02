// The shell carries authenticated RPC; keep device keys and pairing-keychain imports outside the page.
export function deleteHostDeviceKey(_hostId: string): Promise<void> {
  return Promise.resolve()
}
