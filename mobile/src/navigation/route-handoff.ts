import { useCallback } from 'react'
import { useRouter, useNavigation } from 'expo-router'

export type RouteHandoff = ReturnType<typeof useRouter>

// Native routes use Expo directly; the web sibling hands targets outside the page back to the shell.
export function useRouteHandoff(): RouteHandoff {
  return useRouter()
}

// Null without a shell. `returns` says whether the shell goes back to a session's existing entry instead of pushing a second one.
export type ShellSessionHandoff = Readonly<{
  returns: () => boolean
  open: (href: string) => void
}> | null

export function useShellSessionHandoff(): ShellSessionHandoff {
  return null
}

export function useBackPastBeneath(): () => void {
  const router = useRouter()
  const navigation = useNavigation()
  return useCallback(() => {
    if ((navigation.getState()?.index ?? 0) >= 2) {
      router.dismiss(2)
    } else {
      router.back()
    }
  }, [navigation, router])
}
