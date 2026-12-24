// Keep the paired host's flow alive while the phone opens the provider's page.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLatestRefAlways } from '../../hooks/use-latest-ref'
import { HostAccountSignInRun } from '../../../../src/shared/agent-accounts/host-account-sign-in-run'
import {
  isNativeCliAccountProvider,
  type NativeCliAccountProvider
} from '../../../../src/shared/agent-accounts/managed-account-types'
import type { NativeCliSignInStatus } from '../../../../src/shared/agent-accounts/native-cli-sign-in'
import { nativeCliSignInRun } from '../../../../src/shared/agent-accounts/native-cli-sign-in-run'
import type { HostAccountSignInProvider } from '../../../../src/shared/agent-accounts/host-account-sign-in-types'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import {
  HOST_ACCOUNT_SIGN_IN_CANCELLED,
  phoneHostAccountSignInTransport,
  phoneNativeCliTransport,
  type PhoneHostAccountSignInStatus
} from './host-account-sign-in-operations'

export type HostAccountSignInTarget = {
  provider: HostAccountSignInProvider | NativeCliAccountProvider
  /** The saved account to sign in again; absent adds one. */
  accountId?: string
  /** The accounts already saved, so the one an Add made can be named. */
  knownAccountIds?: readonly string[]
  /** What asked for it (a chat notice row), handed back with its outcome. */
  askedBy?: string
}

export type HostAccountSignInView =
  | { kind: 'running'; status: Run['status'] }
  | { kind: 'failed'; error: string }

type Run =
  | HostAccountSignInRun<PhoneHostAccountSignInStatus>
  | ReturnType<typeof nativeCliSignInRun>

type SignInStatus = PhoneHostAccountSignInStatus | NativeCliSignInStatus

function isNativeStatus(status: SignInStatus): status is NativeCliSignInStatus {
  return isNativeCliAccountProvider(status.provider)
}

/** The account the finished sign-in saved: the one asked for, else the one an Add made. */
function signedInLabel(target: HostAccountSignInTarget, status: SignInStatus): string | null {
  if (isNativeStatus(status)) {
    return status.label ?? null
  }
  const accounts = status[status.provider]?.accounts ?? []
  const known = new Set(target.knownAccountIds ?? [])
  return (
    accounts.find((account) =>
      target.accountId ? account.id === target.accountId : !known.has(account.id)
    )?.email ?? null
  )
}

export function useHostAccountSignIn(
  client: RpcClient | null,
  onSignedIn: (label: string | null, target: HostAccountSignInTarget) => void
) {
  // The last sign-in asked for, kept while the sheet slides away.
  const [target, setTarget] = useState<HostAccountSignInTarget | null>(null)
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<HostAccountSignInView>({ kind: 'running', status: null })
  // The run the sheet shows; a failed one stays here so closing the sheet still cancels it on the host.
  const runRef = useRef<Run | null>(null)
  // A lookup that answers after the screen closed must not start a sign-in nothing can cancel.
  const mounted = useRef(false)
  const signedIn = useLatestRefAlways({ client, onSignedIn })

  const start = useCallback(
    (next: HostAccountSignInTarget) => {
      if (!client || !mounted.current) {
        return
      }
      const previous = runRef.current
      // Try again joins the same flow on the host; a different sign-in replaces the one before it.
      if (
        previous &&
        (previous.provider !== next.provider || previous.accountId !== next.accountId)
      ) {
        void previous.cancel().catch(() => undefined)
      }
      const onChange = () => {
        if (runRef.current === run) {
          setView({ kind: 'running', status: run.status })
        }
      }
      const run: Run = isNativeCliAccountProvider(next.provider)
        ? nativeCliSignInRun({
            provider: next.provider,
            accountId: next.accountId,
            ...phoneNativeCliTransport(client),
            onChange
          })
        : new HostAccountSignInRun(
            next.provider,
            next.accountId,
            phoneHostAccountSignInTransport(client, next.provider),
            onChange
          )
      runRef.current = run
      setTarget(next)
      setOpen(true)
      setView({ kind: 'running', status: null })
      run.run().then(
        (status) => {
          // A sign-in the host finished after Cancel still saved the account, so it is still named.
          if (runRef.current === run) {
            runRef.current = null
            setOpen(false)
          }
          if (mounted.current && signedIn.current.client === client) {
            signedIn.current.onSignedIn(signedInLabel(next, status), next)
          }
        },
        (error: unknown) => {
          const message = error instanceof Error ? error.message : String(error)
          if (
            runRef.current === run &&
            (isNativeCliAccountProvider(next.provider) ||
              message !== HOST_ACCOUNT_SIGN_IN_CANCELLED[next.provider])
          ) {
            setView({ kind: 'failed', error: message })
          }
        }
      )
    },
    [client]
  )

  /** Stops the sign-in on the computer and closes the sheet; the computer settles it on its own. */
  const cancel = useCallback(() => {
    const run = runRef.current
    runRef.current = null
    setOpen(false)
    void run?.cancel().catch(() => undefined)
  }, [])

  const submitCode = useCallback(async (code: string): Promise<void> => {
    const run = runRef.current
    if (!run) {
      return
    }
    await run.submitCode(code)
  }, [])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      cancel()
    }
  }, [cancel, client])

  return { target, open, view, start, cancel, submitCode }
}
