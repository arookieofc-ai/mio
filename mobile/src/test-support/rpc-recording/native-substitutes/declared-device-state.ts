// Only declarations back device reads; writes become effects and never feed undeclared bytes into later reads.
// Undeclared storage still throws and notifications remain unlisted.
type DeclaredNotification = {
  readonly request: {
    readonly identifier: string
    readonly content: { readonly data?: unknown }
    readonly trigger?: unknown
  }
}
export type DeclaredDeviceState = {
  readonly deviceStore?: Readonly<Record<string, string>>
  readonly deviceState?: {
    readonly notificationTray?: readonly DeclaredNotification[]
    readonly notificationPermissions?: { readonly status: string; readonly canAskAgain: boolean }
    readonly pushToken?: { readonly type: string; readonly data: string }
  }
}
