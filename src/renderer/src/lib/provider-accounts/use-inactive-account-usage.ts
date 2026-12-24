import { useEffect } from 'react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useAppStore } from '@/store'

/** Desktop previews are debounced by the host. Paired clients already receive them on subscription. */
export function useInactiveAccountUsage(
  local: boolean,
  claudeShown = true,
  codexShown = true
): void {
  const enabled = local && !isWebClientLocation()
  const claude = useAppStore(
    (s) => enabled && claudeShown && s.settings?.claudeManagedAccounts?.some((a) => !a.apiAccount)
  )
  const codex = useAppStore(
    (s) => enabled && codexShown && s.settings?.codexManagedAccounts?.some((a) => !a.apiAccount)
  )
  const fetchClaude = useAppStore((s) => s.fetchInactiveClaudeAccountUsage)
  const fetchCodex = useAppStore((s) => s.fetchInactiveCodexAccountUsage)
  useEffect(() => {
    if (claude) {
      void fetchClaude()
    }
  }, [claude, fetchClaude])
  useEffect(() => {
    if (codex) {
      void fetchCodex()
    }
  }, [codex, fetchCodex])
}
